USE [BioMedicalWaste];
GO

-- Drop procedure if it already exists for clean re-creation
DROP PROCEDURE IF EXISTS [BMWTransaction].[CRUID_BMWTransaction_BagEntry];
GO

CREATE PROCEDURE [BMWTransaction].[CRUID_BMWTransaction_BagEntry]
(
    @BMWBagEntryId BIGINT = NULL,
    @BMWCategoryId TINYINT = NULL,
    @BMWTag VARCHAR(8000) = NULL,
    @BMWVolume DECIMAL(10,2) = NULL,
    @BMWScanCode VARCHAR(MAX) = NULL,
	@BMWDisposalTypeID TINYINT = NULL,
    @BMWUnitID TINYINT = NULL,
    @BMWDisposalLocationID TINYINT = NULL,
    @BMWBagEntryRemark VARCHAR(2000) = NULL,
    @BMWStorageRoomRemark VARCHAR(2000) = NULL,
    @BMWDispatchRemark VARCHAR(2000) = NULL,
    @BMWIsBagEntryDeleted BIT = NULL,
    @BMWStatusID TINYINT = NULL, -- Status parameter for insertion, update, and dataset filtering
    -- Dedicated parameters for child-table bulk inserts (comma-separated IDs)
    @BMWBagTypeIds VARCHAR(MAX) = NULL,
    @BMWBagUnitIds VARCHAR(MAX) = NULL,
    @BMWBagPackageIds VARCHAR(MAX) = NULL,
    -- Standard framework parameters
    @BMWTransUserID TINYINT = NULL,
    @BMWTransValue TINYINT = 0,
    @DBCommand VARCHAR(MAX) = NULL
)
AS
BEGIN -- Procedure Start
    SET NOCOUNT ON;
    
    BEGIN TRY -- Try Catch Block
        -- Check System Maintenance Status
        IF ((SELECT [BMWConfiguration].[MaintenanceStatus]()) = '1')  
        BEGIN 
            EXEC [BMWArchitecture].[ExecuteMessage] @CurrentIdentification = 'Maintenance', @TransMessageId = 5006, @ReplaceWord = ''; 
            RETURN; 
        END;

        -------------------------------------------------------------------
        -- 1. ADD A NEW COMBINED BAG (@BMWTransValue = 1)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 1) 
        Begin
            BEGIN TRANSACTION;

            -- Insert Master Record into BagEntry including StatusID
            INSERT INTO [BMWTransaction].[BagEntry]
            (
                [CategoryId], [Tag], [Volume], [ScanCode], [UnitID], [DisposalTypeID], 
                [DisposalLocationID], [StatusID], [BagEntryRemark], [StorageRoomRemark], [DispatchRemark], 
                [IsBagEntryDeleted], [BaggedBy], [BaggedDate]
            )
            SELECT 
                @BMWCategoryId, @BMWTag, @BMWVolume, @BMWScanCode, @BMWUnitID, 
                @BMWDisposalTypeID, @BMWDisposalLocationID, @BMWStatusID,
                ISNULL(@BMWBagEntryRemark, ''), 
                ISNULL(@BMWStorageRoomRemark, ''), 
                ISNULL(@BMWDispatchRemark, ''), 
                ISNULL(@BMWIsBagEntryDeleted, 0), 
                @BMWTransUserID, 
                GETDATE();

            -- Obtain newly generated BagEntryId
            DECLARE @NewBagEntryId BIGINT = SCOPE_IDENTITY();

            -- Insert Child Records into [BMWTransaction].[BagType]
            IF (@BMWBagTypeIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagTypeIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagType] ([BagEntryId], [WasteTypeId])
                SELECT @NewBagEntryId, CAST(value AS TINYINT)
                FROM STRING_SPLIT(@BMWBagTypeIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Insert Child Records into [BMWTransaction].[BagUnit]
            IF (@BMWBagUnitIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagUnitIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagUnit] ([BagEntryId], [UnitId])
                SELECT @NewBagEntryId, CAST(value AS TINYINT)
                FROM STRING_SPLIT(@BMWBagUnitIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Insert Child Records into [BMWTransaction].[BagPackage]
            IF (@BMWBagPackageIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagPackageIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagPackage] ([BagEntryId], [WardEntryId])
                SELECT @NewBagEntryId, CAST(value AS BIGINT)
                FROM STRING_SPLIT(@BMWBagPackageIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Synchronize StatusID of corresponding package records in [BMWTransaction].[WardEntry]
            UPDATE we
            SET we.[StatusID] = @BMWStatusID,
                we.[BaggedBy] = @BMWTransUserID,
                we.[BaggedDate] = GETDATE()
            FROM [BMWTransaction].[WardEntry] we
            INNER JOIN [BMWTransaction].[BagPackage] bp ON we.[WardEntryId] = bp.[WardEntryId]
            WHERE bp.[BagEntryId] = @NewBagEntryId;

            COMMIT TRANSACTION;

            -- Required Return Call for Add Operation
            EXEC [BMWArchitecture].[ExecuteMessage] 'Add', '5073', @BMWTag;
            RETURN;
        End

        -------------------------------------------------------------------
        -- 2. UPDATE AN EXISTING COMBINED BAG (@BMWTransValue = 2)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 2) 
        Begin
            BEGIN TRANSACTION;

            -- Update Master Record in BagEntry including StatusID
            UPDATE [BMWTransaction].[BagEntry]
            SET [CategoryId] = @BMWCategoryId,
                [Tag] = @BMWTag,
                [Volume] = @BMWVolume,
                [ScanCode] = @BMWScanCode,
				[UnitID]=@BMWUnitID,
                [DisposalTypeID] = @BMWDisposalTypeID,
                [DisposalLocationID] = @BMWDisposalLocationID,
                [StatusID] = @BMWStatusID,
                [BagEntryRemark] = ISNULL(@BMWBagEntryRemark, [BagEntryRemark]),
                [StorageRoomRemark] = ISNULL(@BMWStorageRoomRemark, [StorageRoomRemark]),
                [DispatchRemark] = ISNULL(@BMWDispatchRemark, [DispatchRemark]),
                [IsBagEntryDeleted] = ISNULL(@BMWIsBagEntryDeleted, [IsBagEntryDeleted]),
                [UpdatedBy] = @BMWTransUserID,
                [UpdatedDate] = GETDATE()
            WHERE [BagEntryId] = @BMWBagEntryId;

            -- Revert previously linked WardEntry packages back to IN_STORAGE (StatusID = 10) before refreshing BagPackage
            UPDATE we
            SET we.[StatusID] = 10,
                we.[BaggedBy] = NULL,
                we.[BaggedDate] = NULL
            FROM [BMWTransaction].[WardEntry] we
            INNER JOIN [BMWTransaction].[BagPackage] bp ON we.[WardEntryId] = bp.[WardEntryId]
            WHERE bp.[BagEntryId] = @BMWBagEntryId;

            -- Physically Delete Existing Child Records
            DELETE FROM [BMWTransaction].[BagPackage] WHERE [BagEntryId] = @BMWBagEntryId;
            DELETE FROM [BMWTransaction].[BagUnit] WHERE [BagEntryId] = @BMWBagEntryId;
            DELETE FROM [BMWTransaction].[BagType] WHERE [BagEntryId] = @BMWBagEntryId;

            -- Insert Updated Child Records into [BMWTransaction].[BagType]
            IF (@BMWBagTypeIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagTypeIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagType] ([BagEntryId], [WasteTypeId])
                SELECT @BMWBagEntryId, CAST(value AS TINYINT)
                FROM STRING_SPLIT(@BMWBagTypeIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Insert Updated Child Records into [BMWTransaction].[BagUnit]
            IF (@BMWBagUnitIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagUnitIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagUnit] ([BagEntryId], [UnitId])
                SELECT @BMWBagEntryId, CAST(value AS TINYINT)
                FROM STRING_SPLIT(@BMWBagUnitIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Insert Updated Child Records into [BMWTransaction].[BagPackage]
            IF (@BMWBagPackageIds IS NOT NULL AND LTRIM(RTRIM(@BMWBagPackageIds)) <> '')
            BEGIN
                INSERT INTO [BMWTransaction].[BagPackage] ([BagEntryId], [WardEntryId])
                SELECT @BMWBagEntryId, CAST(value AS BIGINT)
                FROM STRING_SPLIT(@BMWBagPackageIds, ',')
                WHERE LTRIM(RTRIM(value)) <> '';
            END

            -- Synchronize StatusID of corresponding package records in [BMWTransaction].[WardEntry]
            UPDATE we
            SET we.[StatusID] = @BMWStatusID,
                we.[BaggedBy] = @BMWTransUserID,
                we.[BaggedDate] = GETDATE()
            FROM [BMWTransaction].[WardEntry] we
            INNER JOIN [BMWTransaction].[BagPackage] bp ON we.[WardEntryId] = bp.[WardEntryId]
            WHERE bp.[BagEntryId] = @BMWBagEntryId;

            COMMIT TRANSACTION;

            -- Required Return Call for Update Operation
            EXEC [BMWArchitecture].[ExecuteMessage] 'Update', '5074', @BMWTag;
            RETURN;
        End

        -------------------------------------------------------------------
        -- 3. DELETE A COMBINED BAG (@BMWTransValue = 3)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 3) 
        Begin
            BEGIN TRANSACTION;

            DECLARE @DeleteBagTag VARCHAR(8000);
            SELECT @DeleteBagTag = [Tag] FROM [BMWTransaction].[BagEntry] WHERE [BagEntryId] = @BMWBagEntryId;

            -- Revert linked WardEntry packages back to IN_STORAGE (StatusID = 10)
            UPDATE we
            SET we.[StatusID] = 10,
                we.[BaggedBy] = NULL,
                we.[BaggedDate] = NULL
            FROM [BMWTransaction].[WardEntry] we
            INNER JOIN [BMWTransaction].[BagPackage] bp ON we.[WardEntryId] = bp.[WardEntryId]
            WHERE bp.[BagEntryId] = @BMWBagEntryId;

            -- Logical Deletion of Master Record
            UPDATE [BMWTransaction].[BagEntry]
            SET [IsBagEntryDeleted] = 1,
                [UpdatedBy] = @BMWTransUserID,
                [UpdatedDate] = GETDATE()
            WHERE [BagEntryId] = @BMWBagEntryId;

            -- Physical Deletion of Associated Child Records
            DELETE FROM [BMWTransaction].[BagPackage] WHERE [BagEntryId] = @BMWBagEntryId;
            DELETE FROM [BMWTransaction].[BagUnit] WHERE [BagEntryId] = @BMWBagEntryId;
            DELETE FROM [BMWTransaction].[BagType] WHERE [BagEntryId] = @BMWBagEntryId;

            COMMIT TRANSACTION;

            -- Required Return Call for Delete Operation
            EXEC [BMWArchitecture].[ExecuteMessage] 'Delete', '5075', ISNULL(NULLIF(LTRIM(RTRIM(@BMWTag)), ''), ISNULL(@DeleteBagTag, ''));
            RETURN;
        End

       -------------------------------------------------------------------
        -- 4. SELECT SINGLE RECORD FOR BAG ENTRY (@BMWTransValue = 4)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 4) 
        Begin
            SELECT 
                STUFF(
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.Tag)), '') IS NOT NULL THEN CONCAT(' $$ Tag: ', Main.Tag) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(c.WasteCategoryName)), '') IS NOT NULL THEN CONCAT(' $$ Category: ', c.WasteCategoryName) END, '') +
                    ISNULL(CASE WHEN Main.Volume IS NOT NULL THEN CONCAT(' $$ Volume: ', CAST(Main.Volume AS VARCHAR(20))) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(dt.DisposalTypeName)), '') IS NOT NULL THEN CONCAT(' $$ Disposal Type: ', dt.DisposalTypeName) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(dl.DisposalLocationName)), '') IS NOT NULL THEN CONCAT(' $$ Disposal Location: ', dl.DisposalLocationName) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.BagEntryRemark)), '') IS NOT NULL THEN CONCAT(' $$ Bag Entry Remark: ', Main.BagEntryRemark) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.StorageRoomRemark)), '') IS NOT NULL THEN CONCAT(' $$ Storage Room Remark: ', Main.StorageRoomRemark) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.DispatchRemark)), '') IS NOT NULL THEN CONCAT(' $$ Dispatch Remark: ', Main.DispatchRemark) END, ''),
                    1, 4, ''
                ) AS [Waste],
                CONCAT(ISNULL(Main.ScanCode, ''), '') AS [QR],
                Main.BagEntryId AS [Action],
                STUFF(
                    ISNULL(CASE WHEN BagB.UserName IS NOT NULL THEN CONCAT(' $$ Bagged By: ', BagB.UserName) END, '') +
                    ISNULL(CASE WHEN Main.BaggedDate IS NOT NULL THEN CONCAT(' $$ Bagged Date: ', FORMAT(Main.BaggedDate, 'dd-MMM-yy hh:mm tt')) END, '') +
                    ISNULL(
                        CASE 
                            WHEN Main.UpdatedBy IS NOT NULL AND Main.UpdatedDate IS NOT NULL 
                            THEN CONCAT(' $$ Updated By: ', UpdB.UserName, ' $$ Updated Date: ', FORMAT(Main.UpdatedDate, 'dd-MMM-yy hh:mm tt'))
                            ELSE NULL
                        END, 
                        ''
                    ) +
                    ISNULL(
                        CASE 
                            WHEN Main.StorageRoomShiftedBy IS NOT NULL AND Main.StorageRoomShiftedDate IS NOT NULL 
                            THEN CONCAT(' $$ Storage Room Shifted By: ', SRShiftB.UserName, ' $$ Storage Room Shifted Date: ', FORMAT(Main.StorageRoomShiftedDate, 'dd-MMM-yy hh:mm tt'))
                            ELSE NULL
                        END, 
                        ''
                    ) +
                    ISNULL(
                        CASE 
                            WHEN Main.DispatchedBy IS NOT NULL AND Main.DispatchedDate IS NOT NULL 
                            THEN CONCAT(' $$ Dispatched By: ', DispB.UserName, ' $$ Dispatch Date: ', FORMAT(Main.DispatchedDate, 'dd-MMM-yy hh:mm tt'))
                            ELSE NULL
                        END, 
                        ''
                    ),
                    1, 4, ''
                ) AS [User],
                (
                    SELECT STRING_AGG(CAST(bt.[WasteTypeId] AS VARCHAR(MAX)), ',')
                    FROM [BMWTransaction].[BagType] bt
                    WHERE bt.[BagEntryId] = Main.[BagEntryId]
                ) AS [BMWBagTypeIds],
                (
                    SELECT STRING_AGG(CAST(bu.[UnitId] AS VARCHAR(MAX)), ',')
                    FROM [BMWTransaction].[BagUnit] bu
                    WHERE bu.[BagEntryId] = Main.[BagEntryId]
                ) AS [BMWBagUnitIds],
                (
                    SELECT STRING_AGG(CAST(bp.[WardEntryId] AS VARCHAR(MAX)), ',')
                    FROM [BMWTransaction].[BagPackage] bp
                    WHERE bp.[BagEntryId] = Main.[BagEntryId]
                ) AS [BMWBagPackageIds],
                Main.*,
                s.[StatusCode],
                s.[StatusDescription]
            FROM [BMWTransaction].[BagEntry] AS [Main]
            LEFT JOIN [BMWMaster].[WasteCategory] c
                ON c.WasteCategoryId = Main.CategoryId
            LEFT JOIN [BMWMaster].[DisposalType] dt
                ON dt.DisposalTypeId = Main.DisposalTypeID
            LEFT JOIN [BMWMaster].[DisposalLocation] dl
                ON dl.DisposalLocationId = Main.DisposalLocationID
            LEFT JOIN [BMWApplication].[Users] AS [BagB]
                ON [BagB].UserID = [Main].BaggedBy
            LEFT JOIN [BMWApplication].[Users] AS [UpdB]
                ON [UpdB].UserID = [Main].UpdatedBy
            LEFT JOIN [BMWApplication].[Users] AS [SRShiftB]
                ON [SRShiftB].UserID = [Main].StorageRoomShiftedBy
            LEFT JOIN [BMWApplication].[Users] AS [DispB]
                ON [DispB].UserID = [Main].DispatchedBy
            LEFT JOIN [BMWMaster].[Status] AS s
                ON s.StatusID = Main.StatusID
            WHERE [Main].[BagEntryId] = @BMWBagEntryId;

            RETURN;
        End

        -------------------------------------------------------------------
        -- 5. SELECT RECORD LIST / DATASET FOR BAG ENTRY (@BMWTransValue = 5)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 5) 
        Begin
            SELECT 
                STUFF(
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.Tag)), '') IS NOT NULL THEN CONCAT(' $$ Tag: ', Main.Tag) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(c.WasteCategoryName)), '') IS NOT NULL THEN CONCAT(' $$ Category: ', c.WasteCategoryName) END, '') +
                    ISNULL(CASE WHEN Main.Volume IS NOT NULL THEN CONCAT(' $$ Volume: ', CAST(Main.Volume AS VARCHAR(20))) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(dt.DisposalTypeName)), '') IS NOT NULL THEN CONCAT(' $$ Disposal Type: ', dt.DisposalTypeName) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(dl.DisposalLocationName)), '') IS NOT NULL THEN CONCAT(' $$ Disposal Location: ', dl.DisposalLocationName) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.BagEntryRemark)), '') IS NOT NULL THEN CONCAT(' $$ Bag Entry Remark: ', Main.BagEntryRemark) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.StorageRoomRemark)), '') IS NOT NULL THEN CONCAT(' $$ Storage Room Remark: ', Main.StorageRoomRemark) END, '') +
                    ISNULL(CASE WHEN NULLIF(LTRIM(RTRIM(Main.DispatchRemark)), '') IS NOT NULL THEN CONCAT(' $$ Dispatch Remark: ', Main.DispatchRemark) END, '')
                    , 1, 4, ''
                ) As [Waste],
                CONCAT(
                    ISNULL(Main.ScanCode, ''),
                    '' -- Safe multi-argument validation placeholder
                ) As [QR],
                Main.BagEntryId As [Action],
                CONCAT(
                    'Bagged By: ', ISNULL(BagB.UserName, 'N/A'),
                    ' $$ Bagged Date: ', ISNULL(FORMAT(Main.BaggedDate, 'dd-MMM-yy hh:mm tt'), ''),
                    CASE 
                        WHEN Main.UpdatedBy IS NOT NULL AND Main.UpdatedDate IS NOT NULL 
                        THEN CONCAT(' $$ Updated By: ', UpdB.UserName, ' $$ Updated Date: ', FORMAT(Main.UpdatedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END
                ) As [User],
                Main.*,
                s.[StatusCode],
                s.[StatusDescription]
            FROM [BMWTransaction].[BagEntry] [Main]
            LEFT JOIN [BMWMaster].[WasteCategory] c ON c.WasteCategoryId = Main.CategoryId
            LEFT JOIN [BMWMaster].[DisposalType] dt ON dt.DisposalTypeId = Main.DisposalTypeID
            LEFT JOIN [BMWMaster].[DisposalLocation] dl ON dl.DisposalLocationId = Main.DisposalLocationID
			LEFT JOIN [BMWMaster].[Status] AS s ON s.StatusID = Main.StatusID
            LEFT JOIN [BMWApplication].[Users] [BagB] ON [BagB].UserID = [Main].BaggedBy
            LEFT JOIN [BMWApplication].[Users] [UpdB] ON [UpdB].UserID = [Main].UpdatedBy
            WHERE [Main].[IsBagEntryDeleted] = 0
              AND (
                    @BMWBagEntryId IS NULL
                    AND [Main].StatusID = @BMWStatusID
                    OR [Main].BagEntryId = @BMWBagEntryId
                  )
            ORDER BY [Main].[BaggedDate] DESC;

            RETURN;
        End
		
        -------------------------------------------------------------------
        -- 6. SELECT CHECK LIST FOR FRONTEND WASTE CATEGORY (@BMWTransValue = 6)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 6) 
        Begin
            SELECT 0 AS [WasteCategoryId], 'Select Waste Category' AS [WasteCategoryName], '' AS [WasteCategoryColorCode], '' AS [WasteCategoryDefinaition]
            UNION ALL
            SELECT [WasteCategoryId], [WasteCategoryName], [WasteCategoryColorCode], [WasteCategoryDefinaition] 
            FROM [BMWMaster].[WasteCategory];
            
            RETURN;
        End

        -------------------------------------------------------------------
        -- 7. SELECT CHECK LIST FOR FRONTEND WASTE TYPE (@BMWTransValue = 7)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 7) 
        Begin
            SELECT [WasteTypeId], [WasteTypeName], [WasteTypeDescription] 
            FROM [BMWMaster].[WasteType] 
            WHERE [WasteCategoryId] = @BMWCategoryId 
              AND [IsWasteTypeActive] = 'true' 
              AND [IsWasteTypeDeleted] = 'false' 
            ORDER BY [WasteTypeName] ASC;
            
            RETURN;
        End
		
        -------------------------------------------------------------------
        -- 8. SELECT CHECK LIST FOR FRONTEND UNIT (@BMWTransValue = 8)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 8) 
        Begin
            SELECT [UnitId], 
                   CONCAT([Unit], ' ( ', [Short], ' )', ' : ', [UnitCategory]) AS [Unit], 
                   [Description] 
            FROM [BMWMaster].[Unit] 
            WHERE [IsActive] = '1' 
            ORDER BY [UnitId];
            
            RETURN;
        End

        -------------------------------------------------------------------
        -- 9. SELECT FILTERED WARD ENTRY DATASET FOR BAG ENTRY (@BMWTransValue = 9)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 9) 
        Begin
            SELECT 
                CONCAT(
                    'Ward: ', ISNULL(w.WardName, 'N/A'),
                    ' $$ Category: ', ISNULL(c.WasteCategoryName, 'N/A'),
                    ' $$ Type: ', ISNULL(t.WasteTypeName, 'N/A'),
                    ' $$ Status: ', ISNULL(s.StatusCode, 'N/A'),
                    ' $$ Volume: ', CAST(ISNULL(Main.Volume, 0) AS VARCHAR(20)), ' ', ISNULL(u.Unit, ''),
                    ' $$ Remark: ', ISNULL(Main.Remark, ''),
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.WardApprovalRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Approval Remark: ', Main.WardApprovalRemark) 
                        ELSE '' 
                    END,
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.StorageAreaRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Storage Area Remark: ', Main.StorageAreaRemark) 
                        ELSE '' 
                    END,
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.CollectionRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Collection Remark: ', Main.CollectionRemark) 
                        ELSE '' 
                    END,
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.BaggingRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Baggage Remark: ', Main.BaggingRemark) 
                        ELSE '' 
                    END,
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.StorageRoomRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Storage Room Remark: ', Main.StorageRoomRemark) 
                        ELSE '' 
                    END,
                    CASE 
                        WHEN NULLIF(LTRIM(RTRIM(Main.DispatchRemark)), '') IS NOT NULL 
                        THEN CONCAT(' $$ Dispatch Remark: ', Main.DispatchRemark) 
                        ELSE '' 
                    END
                ) As [Waste],
                CONCAT(
                    ISNULL(Main.ScanCode, ''),
                    ' $$ Status: ',
                    ISNULL(s.StatusCode, ''),
                    ' $$ Info: ',
                    ISNULL(s.StatusDescription, '')
                ) As [QR],
                Main.WardEntryId As [Action],
                CONCAT(
                    'Added By: ', ISNULL(AddB.UserName, 'N/A'),
                    ' $$ Added Date: ', ISNULL(FORMAT(Main.AddedDate, 'dd-MMM-yy hh:mm tt'), ''),
                    CASE 
                        WHEN Main.UpdatedBy IS NOT NULL AND Main.UpdatedDate IS NOT NULL 
                        THEN CONCAT(' $$ Updated By: ', UpdB.UserName, ' $$ Updated Date: ', FORMAT(Main.UpdatedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.ApprovedBy IS NOT NULL AND Main.ApprovedDate IS NOT NULL 
                        THEN CONCAT(' $$ Waste Package Approved By: ', ApprB.UserName, ' $$ Waste Package Approval Date: ', FORMAT(Main.ApprovedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.StorageAreaShiftedBy IS NOT NULL AND Main.StorageAreaShiftedDate IS NOT NULL 
                        THEN CONCAT(' $$ Storage Area Shifted By: ', SAShiftB.UserName, ' $$ Storage Area Shifted Date: ', FORMAT(Main.StorageAreaShiftedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.CollectedAndVarifiedBy IS NOT NULL AND Main.CollectedAndVarifiedDate IS NOT NULL 
                        THEN CONCAT(' $$ BMW Collected By: ', ColB.UserName, ' $$ BMW Collection Date: ', FORMAT(Main.CollectedAndVarifiedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.BaggedBy IS NOT NULL AND Main.BaggedDate IS NOT NULL 
                        THEN CONCAT(' $$ BMW Bagged By: ', BagB.UserName, ' $$ BMW Bagged Date: ', FORMAT(Main.BaggedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.StorageRoomShiftedBy IS NOT NULL AND Main.StorageRoomShiftedDate IS NOT NULL 
                        THEN CONCAT(' $$ Storage Room Shifted By: ', SRShiftB.UserName, ' $$ Storage Room Shifted Date: ', FORMAT(Main.StorageRoomShiftedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END,
                    CASE 
                        WHEN Main.DispatchedBy IS NOT NULL AND Main.DispatchedDate IS NOT NULL 
                        THEN CONCAT(' $$ Dispatched By: ', DispB.UserName, ' $$ Dispatch Date: ', FORMAT(Main.DispatchedDate, 'dd-MMM-yy hh:mm tt'))
                        ELSE ''
                    END
                ) As [User]
            FROM [BMWTransaction].[WardEntry] [Main]
            LEFT JOIN [BMWMaster].[Ward] w ON w.WardId = Main.WardId
            LEFT JOIN [BMWMaster].[WasteCategory] c ON c.WasteCategoryId = Main.CategoryId
            LEFT JOIN [BMWMaster].[WasteType] t ON t.WasteTypeId = Main.TypeID
            LEFT JOIN [BMWMaster].[Unit] u ON u.UnitId = Main.UnitID
            LEFT JOIN [BMWMaster].[Status] s ON s.StatusID = Main.StatusID
            LEFT JOIN [BMWApplication].[Users] [AddB] ON [AddB].UserID = [Main].AddedBy
            LEFT JOIN [BMWApplication].[Users] [UpdB] ON [UpdB].UserID = [Main].UpdatedBy
            LEFT JOIN [BMWApplication].[Users] [ApprB] ON [ApprB].UserID = [Main].ApprovedBy
            LEFT JOIN [BMWApplication].[Users] [SAShiftB] ON [SAShiftB].UserID = [Main].StorageAreaShiftedBy
            LEFT JOIN [BMWApplication].[Users] [ColB] ON [ColB].UserID = [Main].CollectedAndVarifiedBy
            LEFT JOIN [BMWApplication].[Users] [BagB] ON [BagB].UserID = [Main].BaggedBy
            LEFT JOIN [BMWApplication].[Users] [SRShiftB] ON [SRShiftB].UserID = [Main].StorageRoomShiftedBy
            LEFT JOIN [BMWApplication].[Users] [DispB] ON [DispB].UserID = [Main].DispatchedBy
            WHERE [Main].[IsWardEntryDeleted] = 'false'
              AND (
                    [Main].[StatusID] = 10
                    OR (
                        @BMWBagEntryId IS NOT NULL
                        AND @BMWBagEntryId > 0
                        AND [Main].[WardEntryId] IN (SELECT [WardEntryId] FROM [BMWTransaction].[BagPackage] WHERE [BagEntryId] = @BMWBagEntryId)
                    )
                  )
              AND [Main].[CategoryId] = @BMWCategoryId
              AND (
                    @BMWBagTypeIds IS NULL 
                    OR LTRIM(RTRIM(@BMWBagTypeIds)) = '' 
                    OR [Main].[TypeID] IN (SELECT CAST(value AS TINYINT) FROM STRING_SPLIT(@BMWBagTypeIds, ','))
                  )
              AND (
                    @BMWBagUnitIds IS NULL 
                    OR LTRIM(RTRIM(@BMWBagUnitIds)) = '' 
                    OR [Main].[UnitID] IN (SELECT CAST(value AS TINYINT) FROM STRING_SPLIT(@BMWBagUnitIds, ','))
                  )
            ORDER BY [Main].[AddedDate] DESC;

            RETURN;
        End

        -------------------------------------------------------------------
        -- 10. UPDATE STORAGE ROOM SHIFT DETAILS (@BMWTransValue = 10)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 10) 
        Begin
            BEGIN TRANSACTION;

            UPDATE [BMWTransaction].[BagEntry]
            SET [StorageRoomRemark] = ISNULL(@BMWStorageRoomRemark, [StorageRoomRemark]),
                [StorageRoomShiftedBy] = @BMWTransUserID,
                [StorageRoomShiftedDate] = GETDATE()
            WHERE [BagEntryId] = @BMWBagEntryId;

            COMMIT TRANSACTION;

            DECLARE @BagTagShift VARCHAR(8000);
            SELECT @BagTagShift = [Tag] FROM [BMWTransaction].[BagEntry] WHERE [BagEntryId] = @BMWBagEntryId;

            EXEC [BMWArchitecture].[ExecuteMessage] 'Update', '5076', @BagTagShift;
            RETURN;
        End

        -------------------------------------------------------------------
        -- 11. UPDATE DISPATCH DETAILS (@BMWTransValue = 11)
        -------------------------------------------------------------------
        IF (@BMWTransValue = 11) 
        Begin
            BEGIN TRANSACTION;

            UPDATE [BMWTransaction].[BagEntry]
            SET [DispatchRemark] = ISNULL(@BMWDispatchRemark, [DispatchRemark]),
                [DispatchedBy] = @BMWTransUserID,
                [DispatchedDate] = GETDATE()
            WHERE [BagEntryId] = @BMWBagEntryId;

            COMMIT TRANSACTION;

            DECLARE @BagTagDisp VARCHAR(8000);
            SELECT @BagTagDisp = [Tag] FROM [BMWTransaction].[BagEntry] WHERE [BagEntryId] = @BMWBagEntryId;

            EXEC [BMWArchitecture].[ExecuteMessage] 'Update', '5077', @BagTagDisp;
            RETURN;
        End

    END TRY -- Try Catch Block End
    BEGIN CATCH  -- Begin Catch Block Start
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        -- Log SQL Error
        INSERT INTO [BMWLog].[SQLLog] ([DML], [ERROR_SEVERITY], [ERROR_STATE], [ERROR_PROCEDURE], [ERROR_LINE], [ERROR_MESSAGE])  
        SELECT @DBCommand AS [DML], ERROR_SEVERITY() AS [ERROR_SEVERITY], ERROR_STATE() AS [ERROR_STATE], ERROR_PROCEDURE() AS [ERROR_PROCEDURE], ERROR_LINE() AS [ERROR_LINE], ERROR_MESSAGE() AS [ERROR_MESSAGE];
        
        -- Return Error Details
        SELECT 206 AS [ResultID], ERROR_SEVERITY() AS ErrorSeverity, ERROR_STATE() AS ErrorState, ERROR_PROCEDURE() AS ErrorProcedure, ERROR_LINE() AS ErrorLine, ERROR_MESSAGE() AS [TransMessage];   
    END CATCH; -- Begin Catch Block End
END -- Procedure End
GO