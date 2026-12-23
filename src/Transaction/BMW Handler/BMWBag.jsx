import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import axios from "axios";
import { QRCodeSVG } from "qrcode.react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
    faShoppingBag,
    faPlus,
    faEdit,
    faTrashAlt,
    faXmark,
    faSave,
    faPrint,
    faQrcode,
    faSearch,
    faSyncAlt,
    faCheck,
    faCheckCircle,
    faExclamationCircle,
    faExclamationTriangle,
    faBan,
    faEnvelope,
    faClipboard,
    faFilePdf,
    faFileExcel,
    faDownload,
    faChevronDown,
    faBoxesPacking,
    faUser,
    faCheckSquare,
    faSquare,
} from "@fortawesome/free-solid-svg-icons";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import DataLoadingOverlay from "../../components/DataLoadingOverlay.jsx";
import { API_BASE_URL } from "../../config/api.js";

const generateUniqueBagCode = () => {
    const timestamp = Date.now();
    const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `BMW-BAG-${timestamp}-${randomPart}`;
};

const formatCurrentTimestamp = (date = new Date()) => {
    const day = String(date.getDate()).padStart(2, "0");
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[date.getMonth()];
    const year = date.getFullYear();

    let hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, "0");
    const seconds = String(date.getSeconds()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const strHours = String(hours).padStart(2, "0");

    return `${day}-${month}-${year} ${strHours}:${minutes}:${seconds} ${ampm}`;
};

const parseIdCsv = (csv) =>
    String(csv ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter((v) => v !== "" && !Number.isNaN(Number(v)))
        .map((v) => Number(v));

const initialForm = {
    BagEntryId: 0,
    CategoryId: 0,
    Tag: "",
    UnitID: 0,
    Volume: "",
    ScanCode: "",
    StatusID: 11,
    BagEntryRemark: "",
};

const BMWBag = ({ settings, profile }) => {
    const [entries, setEntries] = useState([]);
    const [categories, setCategories] = useState([]);
    const [wasteTypes, setWasteTypes] = useState([]);
    const [filterUnits, setFilterUnits] = useState([]);
    const [bagUnits, setBagUnits] = useState([]);
    const [eligiblePackages, setEligiblePackages] = useState([]);

    const [selectedWasteTypeIds, setSelectedWasteTypeIds] = useState([]);
    const [selectedFilterUnitIds, setSelectedFilterUnitIds] = useState([]);
    const [selectedPackageIds, setSelectedPackageIds] = useState([]);
    const [packageSearchFilter, setPackageSearchFilter] = useState("");

    const [loading, setLoading] = useState(true);
    const [loadingTypes, setLoadingTypes] = useState(false);
    const [searchingPackages, setSearchingPackages] = useState(false);
    const [hasSearchedPackages, setHasSearchedPackages] = useState(false);
    const [saving, setSaving] = useState(false);

    const [search, setSearch] = useState("");
    const [pageSize, setPageSize] = useState(10);

    const [isPopupOpen, setIsPopupOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editingRowId, setEditingRowId] = useState(null);
    const [editMeta, setEditMeta] = useState({ waste: "", user: "", statusCode: "COMBINED", statusDescription: "Combined in bag in storage room." });

    const [formData, setFormData] = useState(initialForm);
    const [fieldErrors, setFieldErrors] = useState({});
    const [activeErrorField, setActiveErrorField] = useState(null);
    const [qrGeneratedTime, setQrGeneratedTime] = useState("");
    const [hasPrintedQr, setHasPrintedQr] = useState(false);

    const [notification, setNotification] = useState(null);
    const [errorDialog, setErrorDialog] = useState(null);
    const [confirmDeleteRecord, setConfirmDeleteRecord] = useState(null);
    const [confirmSaveDialog, setConfirmSaveDialog] = useState(false);
    const [confirmSwitchAddDialog, setConfirmSwitchAddDialog] = useState(false);
    const [reprintModalData, setReprintModalData] = useState(null);
    const [activePrintArea, setActivePrintArea] = useState("modal");

    const errorDialogDismissed = useRef(false);
    const defaultNoSwitchRef = useRef(null);

    const loadInitialData = useCallback(async () => {
        setLoading(true);
        try {
            const [catRes, filterUnitRes, bagUnitRes, listRes] = await Promise.all([
                axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 6 }, { withCredentials: true }).catch(() => ({ data: [] })),
                axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 8 }, { withCredentials: true }).catch(() => ({ data: [] })),
                axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 10 }, { withCredentials: true }).catch(() => ({ data: [] })),
                axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 5, StatusID: 11 }, { withCredentials: true }),
            ]);

            setCategories(Array.isArray(catRes.data) ? catRes.data : []);
            setFilterUnits(Array.isArray(filterUnitRes.data) ? filterUnitRes.data : []);
            setBagUnits(Array.isArray(bagUnitRes.data) ? bagUnitRes.data : []);
            setEntries(Array.isArray(listRes.data) ? listRes.data : []);
        } catch (err) {
            const message = normalizeErrorMessage(err.response?.data?.transMessage || err.response?.data?.message || err.message || "Unable to load Combined Bag records.");
            if (!errorDialogDismissed.current) {
                setErrorDialog({ message, operation: "Load Combined Bag data" });
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadInitialData();
    }, [loadInitialData]);

    useEffect(() => {
        if (!notification) return undefined;
        const timer = window.setTimeout(() => setNotification(null), 5000);
        return () => window.clearTimeout(timer);
    }, [notification]);

    useEffect(() => {
        if (confirmSwitchAddDialog) {
            window.setTimeout(() => defaultNoSwitchRef.current?.focus(), 20);
        }
    }, [confirmSwitchAddDialog]);

    const filteredRecords = useMemo(() => {
        const val = search.trim().toLowerCase();
        if (!val) return entries;
        return entries.filter((item) => {
            const waste = item.Waste ?? item.waste ?? "";
            const qr = item.QR ?? item.qr ?? "";
            const user = item.User ?? item.user ?? "";
            return [waste, qr, user].some((field) => String(field).toLowerCase().includes(val));
        });
    }, [entries, search]);

    const exportRows = filteredRecords.slice(0, pageSize);

    const exportColumns = [
        ["Waste", (row) => String(row.Waste ?? row.waste ?? "").replaceAll("$$", " | ")],
        ["QR", (row) => String(row.QR ?? row.qr ?? "").replaceAll("$$", " | ")],
        ["User", (row) => String(row.User ?? row.user ?? "").replaceAll("$$", " | ")],
    ];

    function exportCsv() {
        downloadFile(`${csvText(exportRows, exportColumns)}`, "CombinedBagPackaging.csv", "text/csv;charset=utf-8");
    }

    function exportExcel() {
        const body = exportRows.map((row) => `<tr>${exportColumns.map(([, value]) => `<td>${escapeHtml(value(row))}</td>`).join("")}</tr>`).join("");
        const html = `<html><head><meta charset="utf-8"></head><body><h1>Combined Bag Packaging</h1><table><thead><tr>${exportColumns.map(([name]) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></body></html>`;
        downloadFile(html, "CombinedBagPackaging.xls", "application/vnd.ms-excel");
    }

    async function copyExport() {
        await navigator.clipboard?.writeText(csvText(exportRows, exportColumns));
        setNotification({ type: "success", message: "Combined Bag data copied to the clipboard." });
    }

    async function exportPdf() {
        const previewWindow = window.open("", "_blank");
        if (!previewWindow) return;
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const logo = await loadImageData(settings?.hospitalLogoUrl);
        if (logo) doc.addImage(logo, "PNG", 12, 8, 24, 15);
        doc.setFontSize(16);
        doc.text("Combined Bag Packaging", 148, 16, { align: "center" });
        doc.setFontSize(8);
        doc.text(new Date().toLocaleString(), 285, 14, { align: "right" });
        doc.text(`Generated By: ${profile?.userName ?? ""}`, 285, 20, { align: "right" });
        autoTable(doc, {
            startY: 28,
            head: [exportColumns.map(([name]) => name)],
            body: exportRows.map((row) => exportColumns.map(([, value]) => String(value(row) ?? ""))),
            margin: { left: 12, right: 12 },
            styles: { fontSize: 8 },
        });
        previewWindow.location.href = doc.output("bloburl");
    }

    async function loadImageData(url) {
        if (!url) return null;
        try {
            const response = await fetch(url);
            const blob = await response.blob();
            return await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            });
        } catch {
            return null;
        }
    }

    const fetchWasteTypesByCategory = async (categoryId) => {
        const numericCat = Number(categoryId || 0);
        if (numericCat <= 0) {
            setWasteTypes([]);
            return [];
        }
        setLoadingTypes(true);
        try {
            const res = await axios.post(
                `${API_BASE_URL}/api/bmwhandler/bags`,
                { CategoryId: numericCat, TransactionValue: 7 },
                { withCredentials: true }
            );
            const rows = Array.isArray(res.data) ? res.data : [];
            setWasteTypes(rows);
            return rows;
        } catch (err) {
            showError(err.response?.data?.transMessage || err.response?.data?.message || "Unable to load Waste Types for the selected category.");
            setWasteTypes([]);
            return [];
        } finally {
            setLoadingTypes(false);
        }
    };

    const initializeAddMode = async (reloadDropdowns = true) => {
        const generatedCode = generateUniqueBagCode();
        setIsEditing(false);
        setEditingRowId(null);
        setFormData({
            ...initialForm,
            CategoryId: 0,
            UnitID: 0,
            Volume: "",
            ScanCode: generatedCode,
            Tag: generatedCode,
            StatusID: 11,
        });
        setWasteTypes([]);
        setSelectedWasteTypeIds([]);
        setSelectedFilterUnitIds([]);
        setEligiblePackages([]);
        setSelectedPackageIds([]);
        setPackageSearchFilter("");
        setHasSearchedPackages(false);
        setFieldErrors({});
        setActiveErrorField(null);
        setHasPrintedQr(false);
        setQrGeneratedTime(formatCurrentTimestamp());
        setEditMeta({ waste: "", user: "", statusCode: "COMBINED", statusDescription: "Combined in bag in storage room." });

        if (reloadDropdowns) {
            try {
                const [catRes, unitRes, bagUnitRes] = await Promise.all([
                    axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 6 }, { withCredentials: true }).catch(() => ({ data: [] })),
                    axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 8 }, { withCredentials: true }).catch(() => ({ data: [] })),
                    axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, { TransactionValue: 10 }, { withCredentials: true }).catch(() => ({ data: [] })),
                ]);
                if (Array.isArray(catRes.data) && catRes.data.length > 0) setCategories(catRes.data);
                if (Array.isArray(unitRes.data) && unitRes.data.length > 0) setFilterUnits(unitRes.data);
                if (Array.isArray(bagUnitRes.data) && bagUnitRes.data.length > 0) setBagUnits(bagUnitRes.data);
            } catch {
                // Keep existing cached dropdown lists if refresh check fails
            }
        }
    };

    const handleBtnCRUIDAddNewClick = async () => {
        if (isPopupOpen && isEditing) {
            setConfirmSwitchAddDialog(true);
            return;
        }
        await initializeAddMode(true);
        setIsPopupOpen(true);
    };

    const handleConfirmSwitchToAdd = async () => {
        setConfirmSwitchAddDialog(false);
        await initializeAddMode(true);
        setIsPopupOpen(true);
    };

    const handleDrpWasteCategoryChange = async (nextCategoryId) => {
        const numericCat = Number(nextCategoryId || 0);
        setFormData((prev) => ({ ...prev, CategoryId: numericCat }));
        setSelectedWasteTypeIds([]);
        setEligiblePackages([]);
        setSelectedPackageIds([]);
        setHasSearchedPackages(false);
        clearFieldError("CategoryId");

        if (numericCat > 0) {
            await fetchWasteTypesByCategory(numericCat);
        } else {
            setWasteTypes([]);
        }
    };

    const handleBtnRefreshClick = async () => {
        if (isEditing) {
            // Re-run edit load to restore saved baseline or reload dropdown options
            if (editingRowId) {
                await handleEditBag(editingRowId);
            }
            return;
        }
        await initializeAddMode(true);
    };

    const handleBtnSearchClick = async () => {
        const numericCat = Number(formData.CategoryId || 0);
        if (numericCat <= 0) {
            setFieldErrors((prev) => ({ ...prev, CategoryId: "Please select a Waste Category before searching." }));
            setActiveErrorField("CategoryId");
            return;
        }

        setSearchingPackages(true);
        setHasSearchedPackages(true);
        try {
            const payload = {
                TransactionValue: 9,
                BagEntryId: isEditing && formData.BagEntryId > 0 ? Number(formData.BagEntryId) : null,
                CategoryId: numericCat,
                BagTypeIds: selectedWasteTypeIds.length > 0 ? selectedWasteTypeIds.join(",") : null,
                BagUnitIds: selectedFilterUnitIds.length > 0 ? selectedFilterUnitIds.join(",") : null,
            };
            const res = await axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, payload, { withCredentials: true });
            const rows = Array.isArray(res.data) ? res.data : [];
            setEligiblePackages(rows);

            // Preserve any still-valid selected IDs; in Add mode auto-clear selections not in returned dataset
            const returnedIds = new Set(rows.map((r) => Number(r.Action ?? r.action ?? 0)));
            setSelectedPackageIds((prev) => prev.filter((id) => returnedIds.has(Number(id))));
        } catch (err) {
            showError(err.response?.data?.transMessage || err.response?.data?.message || "Unable to search eligible storage room packages.");
        } finally {
            setSearchingPackages(false);
        }
    };

    const handleEditBag = async (bagEntryId) => {
        try {
            const res = await axios.post(
                `${API_BASE_URL}/api/bmwhandler/bags`,
                { BagEntryId: Number(bagEntryId), TransactionValue: 4 },
                { withCredentials: true }
            );
            const record = res.data;
            if (!record) {
                showError("Selected Combined Bag record could not be found.");
                return;
            }

            const catId = Number(record.CategoryId ?? record.categoryId ?? 0);
            const typeIds = parseIdCsv(record.BMWBagTypeIds ?? record.bmwBagTypeIds);
            const unitIds = parseIdCsv(record.BMWBagUnitIds ?? record.bmwBagUnitIds);
            const pkgIds = parseIdCsv(record.BMWBagPackageIds ?? record.bmwBagPackageIds);
            const scanCode = record.ScanCode ?? record.scanCode ?? "";
            const tag = record.Tag ?? record.tag ?? scanCode;

            setIsEditing(true);
            setEditingRowId(Number(bagEntryId));
            setIsPopupOpen(true);
            setFieldErrors({});
            setActiveErrorField(null);
            setHasPrintedQr(true);
            setQrGeneratedTime(formatCurrentTimestamp());
            setPackageSearchFilter("");

            setFormData({
                BagEntryId: Number(record.BagEntryId ?? record.bagEntryId ?? bagEntryId),
                CategoryId: catId,
                Tag: tag || scanCode,
                UnitID: Number(record.UnitID ?? record.unitID ?? 0),
                Volume: record.Volume !== undefined && record.Volume !== null ? String(record.Volume) : String(record.volume ?? ""),
                ScanCode: scanCode || tag,
                StatusID: Number(record.StatusID ?? record.statusID ?? 11),
                BagEntryRemark: record.BagEntryRemark ?? record.bagEntryRemark ?? "",
            });

            setEditMeta({
                waste: record.Waste ?? record.waste ?? "",
                user: record.User ?? record.user ?? "",
                statusCode: record.StatusCode ?? record.statusCode ?? "COMBINED",
                statusDescription: record.StatusDescription ?? record.statusDescription ?? "Combined in bag in storage room.",
            });

            if (catId > 0) {
                await fetchWasteTypesByCategory(catId);
                setSelectedWasteTypeIds(typeIds);
            } else {
                setWasteTypes([]);
                setSelectedWasteTypeIds([]);
            }
            setSelectedFilterUnitIds(unitIds);
            setSelectedPackageIds(pkgIds);

            // Load eligible + currently linked packages for Edit context
            if (catId > 0) {
                setSearchingPackages(true);
                setHasSearchedPackages(true);
                try {
                    const searchRes = await axios.post(
                        `${API_BASE_URL}/api/bmwhandler/bags`,
                        {
                            TransactionValue: 9,
                            BagEntryId: Number(bagEntryId),
                            CategoryId: catId,
                            BagTypeIds: typeIds.length > 0 ? typeIds.join(",") : null,
                            BagUnitIds: unitIds.length > 0 ? unitIds.join(",") : null,
                        },
                        { withCredentials: true }
                    );
                    setEligiblePackages(Array.isArray(searchRes.data) ? searchRes.data : []);
                } finally {
                    setSearchingPackages(false);
                }
            } else {
                setEligiblePackages([]);
                setHasSearchedPackages(false);
            }
        } catch (err) {
            showError(err.response?.data?.transMessage || err.response?.data?.message || "Unable to load Combined Bag record for editing.");
        }
    };

    const handleDeleteRecord = async () => {
        if (!confirmDeleteRecord) return;
        const bagEntryId = Number(confirmDeleteRecord.Action ?? confirmDeleteRecord.action ?? 0);
        const bagTag = confirmDeleteRecord.Tag ?? confirmDeleteRecord.tag ?? parseQrCell(confirmDeleteRecord.QR ?? confirmDeleteRecord.qr ?? "").scanCode;
        setConfirmDeleteRecord(null);
        try {
            const response = await axios.post(
                `${API_BASE_URL}/api/bmwhandler/bags`,
                {
                    BagEntryId: bagEntryId,
                    Tag: bagTag || "",
                    TransactionValue: 3,
                },
                { withCredentials: true }
            );
            await handleTransaction(
                response.data,
                response.status >= 200 && response.status < 300,
                "Combined Bag deleted successfully.",
                { type: "danger", icon: faCheck }
            );
        } catch (err) {
            showError(err.response?.data?.transMessage || err.response?.data?.message || err.message || "Error deleting Combined Bag.");
        }
    };

    const clearFieldError = (fieldName) => {
        if (fieldErrors[fieldName]) {
            setFieldErrors((current) => {
                const next = { ...current };
                delete next[fieldName];
                return next;
            });
            if (activeErrorField === fieldName) setActiveErrorField(null);
        }
    };

    const validateForm = () => {
        const errors = {};
        if (!formData.CategoryId || Number(formData.CategoryId) <= 0) {
            errors.CategoryId = "Please Select Waste Category.";
        }
        if (selectedWasteTypeIds.length === 0) {
            errors.WasteTypes = "Select at least one Waste Type.";
        }
        if (selectedFilterUnitIds.length === 0) {
            errors.FilterUnits = "Select at least one Filter Unit.";
        }
        if (selectedPackageIds.length === 0) {
            errors.Packages = "Search and select at least one IN_STORAGE package.";
        }
        if (!formData.UnitID || Number(formData.UnitID) <= 0) {
            errors.UnitID = "Please Choose Unit.";
        }
        if (!formData.Volume || Number.isNaN(Number(formData.Volume)) || Number(formData.Volume) <= 0) {
            errors.TxtVolume = "Please Enter Volume.";
        }

        setFieldErrors(errors);
        const firstErrorKey = Object.keys(errors)[0];
        setActiveErrorField(firstErrorKey || null);
        return Object.keys(errors).length === 0;
    };

    const handleProceedAndSaveClick = (e) => {
        e.preventDefault();
        if (saving) return;
        if (!validateForm()) return;
        setConfirmSaveDialog(true);
    };

    const executeConfirmedSave = async () => {
        setConfirmSaveDialog(false);
        if (saving || !validateForm()) return;

        setSaving(true);
        const transactionValue = isEditing ? 2 : 1;
        const activeScanCode = (formData.ScanCode && formData.ScanCode.trim()) || generateUniqueBagCode();
        const activeTag = (formData.Tag && formData.Tag.trim()) || activeScanCode;

        try {
            const payload = {
                TransactionValue: transactionValue,
                BagEntryId: isEditing ? Number(formData.BagEntryId) : null,
                CategoryId: Number(formData.CategoryId),
                Tag: activeTag,
                Volume: Number(formData.Volume),
                ScanCode: activeScanCode,
                UnitID: Number(formData.UnitID),
                StatusID: 11,
                BagEntryRemark: formData.BagEntryRemark ? formData.BagEntryRemark.trim() : "",
                BagTypeIds: selectedWasteTypeIds.join(","),
                BagUnitIds: selectedFilterUnitIds.join(","),
                BagPackageIds: selectedPackageIds.join(","),
            };

            const response = await axios.post(`${API_BASE_URL}/api/bmwhandler/bags`, payload, { withCredentials: true });
            await handleTransaction(
                response.data,
                response.status >= 200 && response.status < 300,
                transactionValue === 1 ? "Combined Bag saved successfully." : "Combined Bag updated successfully."
            );
        } catch (err) {
            showError(err.response?.data?.transMessage || err.response?.data?.message || err.message || "Unable to save Combined Bag.");
        } finally {
            setSaving(false);
        }
    };

    async function handleTransaction(result, responseOk, successMessage, noticeOptions = {}) {
        const resultId = Number(result?.ResultID ?? result?.resultID ?? result?.resultId ?? 0);

        if (!responseOk || resultId === 206) {
            showError(result?.TransMessage ?? result?.transMessage ?? result?.message ?? "The Combined Bag operation failed.");
            return;
        }
        if (resultId === 201) {
            setNotification({ type: "danger", message: result.TransMessage || "Validation error." });
            return;
        }
        if ([202, 204, 205].includes(resultId) || responseOk) {
            setNotification({
                type: resultId === 205 ? "danger" : "success",
                message: result?.TransMessage || successMessage,
                ...noticeOptions,
            });
            setIsPopupOpen(false);
            setIsEditing(false);
            setEditingRowId(null);
            await loadInitialData();
            return;
        }
        if (resultId === 207) {
            setNotification({ type: "danger", message: result.TransMessage });
            window.setTimeout(() => window.location.reload(), 10000);
            return;
        }
        setNotification({ type: "success", message: result?.TransMessage || successMessage, ...noticeOptions });
        setIsPopupOpen(false);
        await loadInitialData();
    }

    function showError(message) {
        errorDialogDismissed.current = false;
        setErrorDialog({ message: normalizeErrorMessage(message), operation: "Combined Bag Packaging transaction" });
    }

    function closeErrorDialog() {
        errorDialogDismissed.current = true;
        setErrorDialog(null);
    }

    // Derived readable displays for QR encoding & UI summaries
    const selectedCategoryObj = categories.find((c) => Number(c.WasteCategoryId ?? c.wasteCategoryId) === Number(formData.CategoryId));
    const categoryDisplayName = Number(formData.CategoryId) > 0
        ? (selectedCategoryObj?.WasteCategoryName ?? selectedCategoryObj?.wasteCategoryName ?? "-")
        : "Not Selected";
    const categoryColorCode = selectedCategoryObj?.WasteCategoryColorCode ?? selectedCategoryObj?.wasteCategoryColorCode ?? "";

    const selectedWasteTypeNames = useMemo(() => {
        const selectedSet = new Set(selectedWasteTypeIds.map(Number));
        return wasteTypes
            .filter((t) => selectedSet.has(Number(t.WasteTypeId ?? t.wasteTypeId)))
            .map((t) => t.WasteTypeName ?? t.wasteTypeName)
            .filter(Boolean);
    }, [wasteTypes, selectedWasteTypeIds]);

    const selectedFilterUnitNames = useMemo(() => {
        const selectedSet = new Set(selectedFilterUnitIds.map(Number));
        return filterUnits
            .filter((u) => selectedSet.has(Number(u.UnitId ?? u.unitId)))
            .map((u) => u.Unit ?? u.unit)
            .filter(Boolean);
    }, [filterUnits, selectedFilterUnitIds]);

    const selectedBagUnitObj = bagUnits.find((u) => Number(u.UnitId ?? u.unitId) === Number(formData.UnitID));
    const bagUnitDisplayName = Number(formData.UnitID) > 0
        ? `${selectedBagUnitObj?.Unit ?? selectedBagUnitObj?.unit ?? ""}${selectedBagUnitObj?.Short ?? selectedBagUnitObj?.short ? ` (${selectedBagUnitObj?.Short ?? selectedBagUnitObj?.short})` : ""}`.trim()
        : "-";
    const volumeDisplay = formData.Volume ? `${formData.Volume}${bagUnitDisplayName !== "-" ? ` ${bagUnitDisplayName}` : ""}` : "-";
    const displayTimestamp = qrGeneratedTime || formatCurrentTimestamp();

    const selectedPackageScanCodes = useMemo(() => {
        const selectedSet = new Set(selectedPackageIds.map(Number));
        return eligiblePackages
            .filter((pkg) => selectedSet.has(Number(pkg.Action ?? pkg.action ?? 0)))
            .map((pkg) => parseQrCell(pkg.QR ?? pkg.qr ?? "").scanCode || `#${pkg.Action ?? pkg.action}`)
            .filter(Boolean);
    }, [eligiblePackages, selectedPackageIds]);

    // Self-contained readable QR text (matching Packaging.jsx human-readable standard)
    const bagQrEncodedPayload = useMemo(() => {
        const lines = [
            `Scan Code: ${formData.ScanCode || "PENDING"}`,
            `Tag: ${formData.Tag || formData.ScanCode || "PENDING"}`,
            `Waste Category: ${categoryDisplayName}`,
            `Waste Types: ${selectedWasteTypeNames.length > 0 ? selectedWasteTypeNames.join(", ") : "-"}`,
            `Units: ${selectedFilterUnitNames.length > 0 ? selectedFilterUnitNames.join(", ") : "-"}`,
            `Bag Unit: ${bagUnitDisplayName}`,
            `Volume: ${volumeDisplay}`,
            `Packages (${selectedPackageIds.length}): ${selectedPackageScanCodes.length > 0 ? selectedPackageScanCodes.join(", ") : "-"}`,
            `Status: ${editMeta.statusCode || "COMBINED"}`,
            `Info: ${editMeta.statusDescription || "Combined in bag in storage room."}`,
            `Time: ${displayTimestamp}`,
        ];
        return lines.join("\n");
    }, [
        formData.ScanCode,
        formData.Tag,
        categoryDisplayName,
        selectedWasteTypeNames,
        selectedFilterUnitNames,
        bagUnitDisplayName,
        volumeDisplay,
        selectedPackageIds.length,
        selectedPackageScanCodes,
        editMeta.statusCode,
        editMeta.statusDescription,
        displayTimestamp,
    ]);

    const visibleEligiblePackages = useMemo(() => {
        const q = packageSearchFilter.trim().toLowerCase();
        if (!q) return eligiblePackages;
        return eligiblePackages.filter((pkg) =>
            [pkg.Waste ?? pkg.waste ?? "", pkg.QR ?? pkg.qr ?? "", pkg.User ?? pkg.user ?? ""]
                .some((f) => String(f).toLowerCase().includes(q))
        );
    }, [eligiblePackages, packageSearchFilter]);

    const parseDelimitedCell = (str) => {
        if (!str) return [];
        return String(str)
            .split("$$")
            .map((item) => {
                const parts = item.split(":");
                const label = parts[0]?.trim() || "";
                const value = parts.slice(1).join(":").trim() || "";
                return { label, value };
            })
            .filter((item) => item.label || item.value);
    };

    const parseQrCell = (str) => {
        if (!str) return { scanCode: "", status: "", info: "" };
        const parts = String(str).split("$$").map((p) => p.trim());
        const scanCode = parts[0] || "";
        const statusPart = parts[1] || "";
        const statusVal = statusPart.includes(":") ? statusPart.split(":").slice(1).join(":").trim() : statusPart;
        const infoPart = parts[2] || "";
        const infoVal = infoPart.includes(":") ? infoPart.split(":").slice(1).join(":").trim() : infoPart;
        return { scanCode, status: statusVal, info: infoVal };
    };

    const getCategoryColorByName = (catName) => {
        if (!catName) return null;
        const match = categories.find(
            (c) => String(c.WasteCategoryName ?? c.wasteCategoryName ?? "").toLowerCase() === String(catName).trim().toLowerCase()
        );
        return match?.WasteCategoryColorCode ?? match?.wasteCategoryColorCode ?? null;
    };

    const triggerPrintQr = (target) => {
        setActivePrintArea(target);
        if (target === "modal") setHasPrintedQr(true);
        window.setTimeout(() => window.print(), 60);
    };

    return (
        <section className="relative rounded-2xl p-4 shadow-sm ring-1 sm:p-6 space-y-5" style={{ background: "var(--app-content-bg)", "--tw-ring-color": "var(--app-border)" }}>
            {notification && <TransactionNotice notification={notification} onDismiss={() => setNotification(null)} />}

            {/* Screen Header matching Section 6.1 */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--app-border)" }}>
                <div className="flex items-center gap-3">
                    <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border shadow-sm"
                        style={{
                            background: "color-mix(in srgb, var(--app-primary) 12%, var(--app-content-bg))",
                            borderColor: "color-mix(in srgb, var(--app-primary) 30%, var(--app-border))",
                            color: "var(--app-primary)",
                        }}
                    >
                        <FontAwesomeIcon icon={faShoppingBag} className="text-lg" />
                    </span>
                    <div>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <h2 className="text-2xl font-bold" style={{ color: "var(--app-text)" }}>
                                Bag Packaging
                            </h2>
                            <p className="text-sm italic" style={{ color: "var(--app-muted-text)" }}>
                                Combined bag from ward packages.
                            </p>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: "var(--app-muted-text)" }}>
                            Bag Packaging Create new combined bag
                        </p>
                    </div>
                </div>

                <button
                    id="BtnCRUIDAddNew"
                    name="BtnCRUIDAddNew"
                    type="button"
                    onClick={handleBtnCRUIDAddNewClick}
                    className="h-10 inline-flex items-center gap-2 rounded-lg px-4 text-sm font-semibold shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2"
                    style={{
                        background: "var(--app-primary)",
                        color: "var(--app-sidebar-active-text, #ffffff)",
                        "--tw-ring-color": "var(--app-focus-ring)",
                    }}
                >
                    <FontAwesomeIcon icon={faPlus} />
                    <span>Add New Bag</span>
                </button>
            </div>

            {/* DataTable Search & Export Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="relative min-w-[12rem] flex-1 sm:max-w-xs flex items-center">
                    <span className="sr-only">Search Combined Bags</span>
                    <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-3 text-sm" style={{ color: "var(--app-muted-text)" }} />
                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search combined bags..."
                        className="h-10 w-full rounded-lg border pl-9 pr-9 text-sm outline-none focus-visible:ring-2"
                        style={{ background: "var(--app-input-bg)", color: "var(--app-text)", borderColor: "var(--app-input-border)", "--tw-ring-color": "var(--app-focus-ring)" }}
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch("")}
                            className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center h-5 w-5 rounded-full hover:opacity-100 opacity-60 transition"
                            style={{ color: "var(--app-muted-text)" }}
                            title="Clear search"
                        >
                            <FontAwesomeIcon icon={faXmark} className="text-xs" />
                        </button>
                    )}
                </label>

                <div className="flex flex-wrap justify-center gap-2">
                    <ExportButton icon={faFilePdf} label="PDF" onClick={exportPdf} />
                    <ExportButton icon={faFileExcel} label="Excel" onClick={exportExcel} />
                    <ExportButton icon={faDownload} label="CSV" onClick={exportCsv} />
                    <ExportButton icon={faClipboard} label="Copy" onClick={copyExport} />
                </div>

                <label className="flex items-center gap-2 text-sm sm:ml-auto" style={{ color: "var(--app-muted-text)" }}>
                    Records
                    <select
                        value={pageSize}
                        onChange={(event) => setPageSize(Number(event.target.value))}
                        className="h-10 rounded-lg border px-2"
                        style={{ background: "var(--app-input-bg)", color: "var(--app-text)", borderColor: "var(--app-input-border)" }}
                    >
                        <option value="10">10</option>
                        <option value="25">25</option>
                        <option value="50">50</option>
                    </select>
                </label>
            </div>

            {/* Combined Bag Data Grid (StatusID = 11 COMBINED) */}
            <div
                className="relative overflow-x-auto rounded-xl border"
                aria-busy={loading}
                style={{ background: "var(--app-content-bg)", borderColor: "var(--app-border)" }}
            >
                <table className="w-full text-left text-sm min-w-[850px]">
                    <thead
                        className="border-b text-xs uppercase font-semibold"
                        style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)", color: "var(--app-muted-text)" }}
                    >
                        <tr>
                            <th className="p-3 text-center">Waste</th>
                            <th className="p-3 text-center">QR</th>
                            <th className="p-3 text-center min-w-[110px]">Action</th>
                            <th className="p-3 text-center">User</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: "var(--app-border)" }}>
                        {loading ? (
                            <tr>
                                <td colSpan="4" className="p-8 text-center" style={{ color: "var(--app-muted-text)" }}>
                                    Loading combined bags...
                                </td>
                            </tr>
                        ) : exportRows.length === 0 ? (
                            <tr>
                                <td colSpan="4" className="p-8 text-center" style={{ color: "var(--app-muted-text)" }}>
                                    No combined bag records found.
                                </td>
                            </tr>
                        ) : (
                            exportRows.map((item, index) => {
                                const actionId = Number(item.Action ?? item.action ?? item.BagEntryId ?? item.bagEntryId ?? index);
                                const isRowEditing = isEditing && editingRowId === actionId;
                                const wasteValue = item.Waste ?? item.waste ?? "";
                                const qrValue = item.QR ?? item.qr ?? "";
                                const userValue = item.User ?? item.user ?? "";
                                const rowStatusCode = item.StatusCode ?? item.statusCode ?? "COMBINED";
                                const rowStatusDesc = item.StatusDescription ?? item.statusDescription ?? "Combined in bag in storage room.";
                                const rowScanCode = item.ScanCode ?? item.scanCode ?? parseQrCell(qrValue).scanCode;
                                const rowTag = item.Tag ?? item.tag ?? rowScanCode;

                                const wasteItems = parseDelimitedCell(wasteValue);
                                const userItems = parseDelimitedCell(userValue);

                                return (
                                    <tr
                                        key={`bag-${actionId}-${index}`}
                                        className="transition hover:opacity-95"
                                        style={{
                                            background: isRowEditing ? "color-mix(in srgb, var(--app-primary) 15%, var(--app-content-bg))" : "transparent",
                                            borderColor: "var(--app-border)",
                                            color: "var(--app-text)",
                                        }}
                                    >
                                        <td className="p-3 align-top space-y-1">
                                            {wasteItems.map((w, idx) => {
                                                const isCat = w.label.toLowerCase() === "category";
                                                const catColor = isCat ? getCategoryColorByName(w.value) : null;
                                                return (
                                                    <div key={`bw-${idx}`} className="text-xs flex items-center flex-wrap gap-1">
                                                        <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>{w.label}:</span>
                                                        {isCat ? (
                                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-xs font-semibold" style={{ background: "var(--app-content-bg)", borderColor: catColor || "var(--app-border)", color: "var(--app-text)" }}>
                                                                <span className="h-2.5 w-2.5 rounded-sm inline-block shrink-0" style={{ background: catColor || "var(--app-muted-text)" }} />
                                                                {w.value}
                                                            </span>
                                                        ) : (
                                                            <span className="font-medium">{w.value}</span>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </td>

                                        <td className="p-3 align-top space-y-1.5 font-mono text-xs">
                                            <div>
                                                <span className="font-semibold text-xs font-sans" style={{ color: "var(--app-muted-text)" }}>Scan Code:</span>{" "}
                                                <span className="font-bold">{rowScanCode || "-"}</span>
                                            </div>
                                            <div>
                                                <span className="font-semibold text-xs font-sans" style={{ color: "var(--app-muted-text)" }}>Status:</span>{" "}
                                                <span className="font-medium">{rowStatusCode}</span>
                                            </div>
                                            <div>
                                                <span className="font-semibold text-xs font-sans" style={{ color: "var(--app-muted-text)" }}>Info:</span>{" "}
                                                <span className="font-medium font-sans">{rowStatusDesc}</span>
                                            </div>
                                            <div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const parsedCategory = wasteItems.find((i) => i.label.toLowerCase() === "category")?.value || "-";
                                                        const parsedVolume = wasteItems.find((i) => i.label.toLowerCase() === "volume")?.value || "-";
                                                        const qrText = [
                                                            `Scan Code: ${rowScanCode}`,
                                                            `Tag: ${rowTag}`,
                                                            `Waste Category: ${parsedCategory}`,
                                                            `Volume: ${parsedVolume}`,
                                                            `Status: ${rowStatusCode}`,
                                                            `Info: ${rowStatusDesc}`,
                                                        ].join("\n");
                                                        setReprintModalData({
                                                            scanCode: rowScanCode,
                                                            tag: rowTag,
                                                            catName: parsedCategory,
                                                            volume: parsedVolume,
                                                            status: rowStatusCode,
                                                            info: rowStatusDesc,
                                                            qrPayload: qrText,
                                                        });
                                                    }}
                                                    className="mt-1 flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border transition hover:opacity-80 shadow-sm font-sans"
                                                    style={{ borderColor: "var(--app-primary)", color: "var(--app-primary)", background: "color-mix(in srgb, var(--app-primary) 10%, var(--app-content-bg))" }}
                                                >
                                                    <FontAwesomeIcon icon={faPrint} /> Print QR Code
                                                </button>
                                            </div>
                                        </td>

                                        <td className="p-3 text-center align-middle">
                                            <div className="inline-flex items-center justify-center gap-2">
                                                <IconButton
                                                    label="Edit combined bag"
                                                    icon={faEdit}
                                                    variant="edit"
                                                    onClick={() => handleEditBag(actionId)}
                                                />
                                                <IconButton
                                                    label="Delete combined bag"
                                                    icon={faTrashAlt}
                                                    variant="delete"
                                                    onClick={() => setConfirmDeleteRecord(item)}
                                                />
                                            </div>
                                        </td>

                                        <td className="p-3 align-top text-xs space-y-1" style={{ color: "var(--app-muted-text)" }}>
                                            {userItems.map((u, idx) => (
                                                <div key={`bu-${idx}`} className="flex flex-wrap gap-1 leading-tight">
                                                    <span className="font-semibold">{u.label}:</span>
                                                    <span className="font-normal" style={{ color: "var(--app-text)" }}>{u.value}</span>
                                                </div>
                                            ))}
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
                {loading && <DataLoadingOverlay message="Loading combined bag records, please wait" />}
            </div>

            {/* FrmCRUIDNewEdit Popup (~80% responsive width, centered) */}
            {isPopupOpen && (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
                    style={{ background: "var(--app-overlay-bg, rgba(15, 23, 42, 0.55))" }}
                >
                    <div
                        id="FrmCRUIDNewEdit"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="LblMode"
                        className="w-full lg:w-[80vw] max-w-[1440px] max-h-[92vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden my-auto"
                        style={{
                            background: "var(--app-content-bg)",
                            color: "var(--app-text)",
                            borderColor: "var(--app-border)",
                        }}
                    >
                        {/* Heading Bar: LblMode (Left), LblModeInfo (Center), Close (Right) */}
                        <div
                            className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 shrink-0"
                            style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                    id="LblMode"
                                    className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-bold shadow-sm"
                                    style={{
                                        background: "color-mix(in srgb, var(--app-primary) 12%, var(--app-content-bg))",
                                        borderColor: "color-mix(in srgb, var(--app-primary) 35%, var(--app-border))",
                                        color: "var(--app-primary)",
                                    }}
                                >
                                    <FontAwesomeIcon icon={isEditing ? faEdit : faPlus} />
                                    <span>{isEditing ? "Edit" : "Add"}</span>
                                </span>

                                {isEditing && (
                                    <button
                                        type="button"
                                        onClick={handleBtnCRUIDAddNewClick}
                                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85"
                                        style={{
                                            borderColor: "var(--app-primary)",
                                            color: "var(--app-primary)",
                                            background: "var(--app-content-bg)",
                                        }}
                                        title="Switch to Add New Combined Bag"
                                    >
                                        <FontAwesomeIcon icon={faPlus} /> New Bag
                                    </button>
                                )}
                            </div>

                            <div className="flex-1 text-center min-w-[12rem] px-2">
                                <span
                                    id="LblModeInfo"
                                    className="inline-flex items-center gap-2 rounded-lg border px-3 py-1 font-mono text-xs sm:text-sm font-bold shadow-sm truncate max-w-full"
                                    style={{
                                        background: "var(--app-content-bg)",
                                        borderColor: "var(--app-border)",
                                        color: "var(--app-text)",
                                    }}
                                    title={formData.Tag || formData.ScanCode}
                                >
                                    <FontAwesomeIcon icon={faQrcode} style={{ color: "var(--app-primary)" }} />
                                    <span className="truncate">{formData.Tag || formData.ScanCode || "New Combined Bag"}</span>
                                </span>
                            </div>

                            <button
                                type="button"
                                aria-label="Close FrmCRUIDNewEdit"
                                onClick={() => setIsPopupOpen(false)}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-sm transition hover:opacity-80"
                                style={{
                                    borderColor: "var(--app-border)",
                                    color: "var(--app-text)",
                                    background: "var(--app-content-bg)",
                                }}
                            >
                                <FontAwesomeIcon icon={faXmark} />
                            </button>
                        </div>

                        {/* Main Operational Container: CntCRUID */}
                        <form onSubmit={handleProceedAndSaveClick} className="flex-1 overflow-y-auto p-4 sm:p-6">
                            <div
                                id="CntCRUID"
                                className={`grid gap-5 items-stretch ${
                                    isEditing
                                        ? "grid-cols-1 lg:grid-cols-[20%_minmax(0,1fr)_minmax(0,1.15fr)]"
                                        : "grid-cols-1 lg:grid-cols-2"
                                }`}
                            >
                                {/* COLUMN 1: DrpWasteCategory (20%), LstWasteType (30%), LstUnit (30%), Refresh/Search (20%) */}
                                <div
                                    className="flex flex-col rounded-xl border p-3.5 shadow-sm lg:min-h-[600px]"
                                    style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                                >
                                    {/* DrpWasteCategory (~20%) */}
                                    <div className="relative flex flex-col justify-center lg:basis-[20%] pb-3">
                                        <label
                                            className="block text-xs font-semibold uppercase mb-1"
                                            style={{ color: "var(--app-muted-text)" }}
                                        >
                                            Waste Category <span style={{ color: "#dc2626" }}>*</span>
                                        </label>
                                        {fieldErrors.CategoryId && activeErrorField === "CategoryId" && (
                                            <ValidationPopover message={fieldErrors.CategoryId} />
                                        )}
                                        <CategoryPicker
                                            name="DrpWasteCategory"
                                            value={formData.CategoryId}
                                            categories={categories}
                                            hasError={Boolean(fieldErrors.CategoryId)}
                                            onChange={handleDrpWasteCategoryChange}
                                            onFocus={() => fieldErrors.CategoryId && setActiveErrorField("CategoryId")}
                                        />
                                    </div>

                                    {/* LstWasteType (~30%) */}
                                    <div className="relative flex flex-col lg:basis-[30%] min-h-[150px] pb-3">
                                        {fieldErrors.WasteTypes && activeErrorField === "WasteTypes" && (
                                            <ValidationPopover message={fieldErrors.WasteTypes} />
                                        )}
                                        <MultiSelectChecklist
                                            name="LstWasteType"
                                            label="Waste Type"
                                            required
                                            items={wasteTypes}
                                            selectedIds={selectedWasteTypeIds}
                                            getId={(item) => Number(item.WasteTypeId ?? item.wasteTypeId)}
                                            getLabel={(item) => item.WasteTypeName ?? item.wasteTypeName ?? ""}
                                            getSubtitle={(item) => item.WasteTypeDescription ?? item.wasteTypeDescription ?? ""}
                                            loading={loadingTypes}
                                            hasError={Boolean(fieldErrors.WasteTypes)}
                                            emptyText={
                                                Number(formData.CategoryId) > 0
                                                    ? "No active waste types found for this category."
                                                    : "Select a Waste Category to load Waste Types."
                                            }
                                            onChange={(nextIds) => {
                                                setSelectedWasteTypeIds(nextIds);
                                                clearFieldError("WasteTypes");
                                            }}
                                            onFocus={() => fieldErrors.WasteTypes && setActiveErrorField("WasteTypes")}
                                        />
                                    </div>

                                    {/* LstUnit (~30%, Independent) */}
                                    <div className="relative flex flex-col lg:basis-[30%] min-h-[150px] pb-3">
                                        {fieldErrors.FilterUnits && activeErrorField === "FilterUnits" && (
                                            <ValidationPopover message={fieldErrors.FilterUnits} />
                                        )}
                                        <MultiSelectChecklist
                                            name="LstUnit"
                                            label="Unit Filter (Independent)"
                                            required
                                            items={filterUnits}
                                            selectedIds={selectedFilterUnitIds}
                                            getId={(item) => Number(item.UnitId ?? item.unitId)}
                                            getLabel={(item) => item.Unit ?? item.unit ?? ""}
                                            getSubtitle={(item) => item.Description ?? item.description ?? ""}
                                            hasError={Boolean(fieldErrors.FilterUnits)}
                                            emptyText="No active units available."
                                            onChange={(nextIds) => {
                                                setSelectedFilterUnitIds(nextIds);
                                                clearFieldError("FilterUnits");
                                            }}
                                            onFocus={() => fieldErrors.FilterUnits && setActiveErrorField("FilterUnits")}
                                        />
                                    </div>

                                    {/* Refresh & Search Button Area (~20%, raised with theme-aware top border) */}
                                    <div
                                        className="lg:basis-[20%] mt-auto flex flex-col justify-center rounded-xl border-t px-3 py-3 shadow-md"
                                        style={{
                                            background: "var(--app-content-bg)",
                                            borderColor: "color-mix(in srgb, var(--app-primary) 35%, var(--app-border))",
                                            boxShadow: "0 -2px 10px -3px rgba(0, 0, 0, 0.08), 0 4px 12px -2px rgba(0, 0, 0, 0.12)",
                                        }}
                                    >
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                id="BtnRefresh"
                                                name="BtnRefresh"
                                                type="button"
                                                onClick={handleBtnRefreshClick}
                                                className="h-10 flex-1 min-w-[92px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs sm:text-sm font-semibold shadow-sm transition hover:opacity-85"
                                                style={{
                                                    borderColor: "var(--app-border)",
                                                    color: "var(--app-text)",
                                                    background: "var(--app-page-bg)",
                                                }}
                                            >
                                                <FontAwesomeIcon icon={faSyncAlt} />
                                                <span>Refresh</span>
                                            </button>

                                            <button
                                                id="BtnSearch"
                                                name="BtnSearch"
                                                type="button"
                                                disabled={searchingPackages}
                                                onClick={handleBtnSearchClick}
                                                className="h-10 flex-1 min-w-[92px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold shadow-sm transition hover:opacity-90 disabled:opacity-60"
                                                style={{
                                                    background: "var(--app-primary)",
                                                    color: "var(--app-sidebar-active-text, #ffffff)",
                                                }}
                                            >
                                                <FontAwesomeIcon icon={faSearch} spin={searchingPackages} />
                                                <span>{searchingPackages ? "Searching..." : "Search"}</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* COLUMN 2: Edit-Only Information (Hidden in Add Mode) */}
                                {isEditing && (
                                    <div className="flex flex-col gap-4">
                                        {/* Block 1: Waste Information */}
                                        <div
                                            className="rounded-xl border p-4 shadow-md space-y-3"
                                            style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                                        >
                                            <div className="flex items-center gap-2 border-b pb-2" style={{ borderColor: "var(--app-border)" }}>
                                                <FontAwesomeIcon icon={faBoxesPacking} style={{ color: "var(--app-primary)" }} />
                                                <h4 className="text-sm font-bold uppercase tracking-wide" style={{ color: "var(--app-text)" }}>
                                                    Waste Information
                                                </h4>
                                            </div>
                                            <div className="space-y-2 text-xs">
                                                {parseDelimitedCell(editMeta.waste).length === 0 ? (
                                                    <p style={{ color: "var(--app-muted-text)" }}>No waste details recorded.</p>
                                                ) : (
                                                    parseDelimitedCell(editMeta.waste).map((w, idx) => {
                                                        const isCat = w.label.toLowerCase() === "category";
                                                        const catColor = isCat ? getCategoryColorByName(w.value) : null;
                                                        return (
                                                            <div key={`ew-${idx}`} className="flex flex-wrap items-center gap-1.5 border-b border-dashed pb-1.5 last:border-b-0 last:pb-0" style={{ borderColor: "var(--app-border)" }}>
                                                                <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>{w.label}:</span>
                                                                {isCat ? (
                                                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-xs font-semibold" style={{ background: "var(--app-content-bg)", borderColor: catColor || "var(--app-border)", color: "var(--app-text)" }}>
                                                                        <span className="h-2.5 w-2.5 rounded-sm inline-block shrink-0" style={{ background: catColor || "var(--app-muted-text)" }} />
                                                                        {w.value}
                                                                    </span>
                                                                ) : (
                                                                    <span className="font-medium break-words" style={{ color: "var(--app-text)" }}>{w.value}</span>
                                                                )}
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </div>

                                        {/* Block 2: User Information */}
                                        <div
                                            className="rounded-xl border p-4 shadow-md space-y-3"
                                            style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                                        >
                                            <div className="flex items-center gap-2 border-b pb-2" style={{ borderColor: "var(--app-border)" }}>
                                                <FontAwesomeIcon icon={faUser} style={{ color: "var(--app-primary)" }} />
                                                <h4 className="text-sm font-bold uppercase tracking-wide" style={{ color: "var(--app-text)" }}>
                                                    User Information
                                                </h4>
                                            </div>
                                            <div className="space-y-2 text-xs">
                                                {parseDelimitedCell(editMeta.user).length === 0 ? (
                                                    <p style={{ color: "var(--app-muted-text)" }}>No audit user details recorded.</p>
                                                ) : (
                                                    parseDelimitedCell(editMeta.user).map((u, idx) => (
                                                        <div key={`eu-${idx}`} className="flex flex-wrap items-center gap-1.5 border-b border-dashed pb-1.5 last:border-b-0 last:pb-0" style={{ borderColor: "var(--app-border)" }}>
                                                            <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>{u.label}:</span>
                                                            <span className="font-medium break-words" style={{ color: "var(--app-text)" }}>{u.value}</span>
                                                        </div>
                                                    ))
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* COLUMN 3: Eligible Packages + UnitID/TxtVolume + QR Display/Print + Action Buttons */}
                                <div className="flex flex-col gap-4">
                                    {/* Eligible Packages Selection Panel (StatusID = 10 IN_STORAGE) */}
                                    <div
                                        className="relative rounded-xl border p-3.5 shadow-sm space-y-2.5"
                                        style={{
                                            background: "var(--app-page-bg)",
                                            borderColor: fieldErrors.Packages ? "#dc2626" : "var(--app-border)",
                                        }}
                                    >
                                        {fieldErrors.Packages && activeErrorField === "Packages" && (
                                            <ValidationPopover message={fieldErrors.Packages} />
                                        )}
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-bold uppercase" style={{ color: "var(--app-text)" }}>
                                                    Eligible Storage Packages (IN_STORAGE) <span style={{ color: "#dc2626" }}>*</span>
                                                </span>
                                                <span
                                                    className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                                    style={{
                                                        background: "color-mix(in srgb, var(--app-primary) 15%, var(--app-content-bg))",
                                                        color: "var(--app-primary)",
                                                    }}
                                                >
                                                    {selectedPackageIds.length} / {eligiblePackages.length} Selected
                                                </span>
                                            </div>

                                            {eligiblePackages.length > 0 && (
                                                <div className="flex items-center gap-2 text-xs">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedPackageIds(eligiblePackages.map((p) => Number(p.Action ?? p.action)));
                                                            clearFieldError("Packages");
                                                        }}
                                                        className="font-semibold hover:underline"
                                                        style={{ color: "var(--app-primary)" }}
                                                    >
                                                        Select All
                                                    </button>
                                                    <span style={{ color: "var(--app-muted-text)" }}>|</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedPackageIds([])}
                                                        className="font-semibold hover:underline"
                                                        style={{ color: "var(--app-muted-text)" }}
                                                    >
                                                        Clear
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {eligiblePackages.length > 0 && (
                                            <div className="relative">
                                                <FontAwesomeIcon icon={faSearch} className="absolute left-2.5 top-2.5 text-xs" style={{ color: "var(--app-muted-text)" }} />
                                                <input
                                                    type="text"
                                                    value={packageSearchFilter}
                                                    onChange={(e) => setPackageSearchFilter(e.target.value)}
                                                    placeholder="Filter packages by QR scan code or ward..."
                                                    className="h-8 w-full rounded-lg border pl-8 pr-7 text-xs outline-none"
                                                    style={{ background: "var(--app-input-bg, var(--app-content-bg))", borderColor: "var(--app-border)", color: "var(--app-text)" }}
                                                />
                                                {packageSearchFilter && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPackageSearchFilter("")}
                                                        className="absolute right-2 top-2 text-xs opacity-70 hover:opacity-100"
                                                    >
                                                        <FontAwesomeIcon icon={faXmark} />
                                                    </button>
                                                )}
                                            </div>
                                        )}

                                        <div
                                            className="max-h-44 overflow-y-auto rounded-lg border divide-y"
                                            style={{ background: "var(--app-content-bg)", borderColor: "var(--app-border)" }}
                                        >
                                            {searchingPackages ? (
                                                <p className="p-4 text-center text-xs" style={{ color: "var(--app-muted-text)" }}>
                                                    Searching storage room packages (StatusID = 10)...
                                                </p>
                                            ) : visibleEligiblePackages.length === 0 ? (
                                                <p className="p-4 text-center text-xs" style={{ color: "var(--app-muted-text)" }}>
                                                    {hasSearchedPackages
                                                        ? "No IN_STORAGE packages matched the selected Category / Waste Type / Unit filters."
                                                        : "Select Waste Category, Waste Types, and Units on the left, then click Search to load eligible packages."}
                                                </p>
                                            ) : (
                                                visibleEligiblePackages.map((pkg, idx) => {
                                                    const pkgId = Number(pkg.Action ?? pkg.action ?? 0);
                                                    const checked = selectedPackageIds.includes(pkgId);
                                                    const pkgQr = parseQrCell(pkg.QR ?? pkg.qr ?? "");
                                                    const pkgWaste = parseDelimitedCell(pkg.Waste ?? pkg.waste ?? "");
                                                    const summaryText = pkgWaste
                                                        .filter((w) => ["ward", "type", "volume"].includes(w.label.toLowerCase()))
                                                        .map((w) => `${w.label}: ${w.value}`)
                                                        .join(" • ");

                                                    return (
                                                        <label
                                                            key={`pkg-opt-${pkgId}-${idx}`}
                                                            className="flex items-start gap-2.5 p-2.5 text-xs cursor-pointer transition hover:opacity-90"
                                                            style={{
                                                                background: checked ? "color-mix(in srgb, var(--app-primary) 10%, var(--app-content-bg))" : "transparent",
                                                                borderColor: "var(--app-border)",
                                                            }}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={checked}
                                                                onChange={() => {
                                                                    setSelectedPackageIds((prev) =>
                                                                        checked ? prev.filter((id) => id !== pkgId) : [...prev, pkgId]
                                                                    );
                                                                    clearFieldError("Packages");
                                                                }}
                                                                className="mt-0.5 h-4 w-4 rounded accent-[var(--app-primary)] shrink-0"
                                                            />
                                                            <div className="min-w-0 flex-1 space-y-0.5">
                                                                <div className="flex flex-wrap items-center justify-between gap-1">
                                                                    <span className="font-mono font-bold" style={{ color: "var(--app-primary)" }}>
                                                                        {pkgQr.scanCode || `Package #${pkgId}`}
                                                                    </span>
                                                                    {pkgQr.status && (
                                                                        <span
                                                                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold border"
                                                                            style={{ borderColor: "var(--app-border)", color: "var(--app-muted-text)" }}
                                                                        >
                                                                            {pkgQr.status}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-[11px] truncate" style={{ color: "var(--app-text)" }} title={summaryText}>
                                                                    {summaryText || pkg.Waste}
                                                                </p>
                                                            </div>
                                                        </label>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>

                                    {/* Block 1: UnitID & TxtVolume */}
                                    <div
                                        className="rounded-xl border p-3.5 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-3"
                                        style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                                    >
                                        <div className="relative">
                                            <label className="block text-xs font-semibold uppercase mb-1" style={{ color: "var(--app-muted-text)" }}>
                                                Unit <span style={{ color: "#dc2626" }}>*</span>
                                            </label>
                                            {fieldErrors.UnitID && activeErrorField === "UnitID" && (
                                                <ValidationPopover message={fieldErrors.UnitID} />
                                            )}
                                            <select
                                                name="UnitID"
                                                value={formData.UnitID}
                                                onFocus={() => fieldErrors.UnitID && setActiveErrorField("UnitID")}
                                                onChange={(e) => {
                                                    setFormData((prev) => ({ ...prev, UnitID: Number(e.target.value) }));
                                                    clearFieldError("UnitID");
                                                }}
                                                className="w-full h-10 rounded-lg border p-2 text-sm outline-none transition"
                                                style={{
                                                    background: "var(--app-content-bg)",
                                                    borderColor: fieldErrors.UnitID ? "#dc2626" : "var(--app-border)",
                                                    color: "var(--app-text)",
                                                }}
                                            >
                                                <option value={0}>-- Choose Unit --</option>
                                                {bagUnits.map((u, index) => {
                                                    const id = Number(u.UnitId ?? u.unitId ?? index);
                                                    const unitName = u.Unit ?? u.unit ?? "Unit";
                                                    const short = u.Short ?? u.short ?? "";
                                                    return (
                                                        <option key={`bag-unit-${id}`} value={id}>
                                                            {unitName} {short ? `(${short})` : ""}
                                                        </option>
                                                    );
                                                })}
                                            </select>
                                        </div>

                                        <div className="relative">
                                            <label className="block text-xs font-semibold uppercase mb-1" style={{ color: "var(--app-muted-text)" }}>
                                                Volume <span style={{ color: "#dc2626" }}>*</span>
                                            </label>
                                            {fieldErrors.TxtVolume && activeErrorField === "TxtVolume" && (
                                                <ValidationPopover message={fieldErrors.TxtVolume} />
                                            )}
                                            <input
                                                type="text"
                                                name="TxtVolume"
                                                autoComplete="off"
                                                value={formData.Volume}
                                                onFocus={() => fieldErrors.TxtVolume && setActiveErrorField("TxtVolume")}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                                        setFormData((prev) => ({ ...prev, Volume: val }));
                                                        clearFieldError("TxtVolume");
                                                    }
                                                }}
                                                placeholder="0.00"
                                                className="w-full h-10 rounded-lg border p-2 text-sm outline-none transition"
                                                style={{
                                                    background: "var(--app-content-bg)",
                                                    borderColor: fieldErrors.TxtVolume ? "#dc2626" : "var(--app-border)",
                                                    color: "var(--app-text)",
                                                }}
                                            />
                                        </div>
                                    </div>

                                    {/* Block 2: QR Code Display & Print (Self-Contained Combined Bag Payload) */}
                                    <div
                                        className="rounded-xl border p-3.5 shadow-sm flex flex-col sm:flex-row items-center gap-4"
                                        style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                                    >
                                        <div
                                            id={activePrintArea === "modal" ? "printable-qr-area" : "preview-qr-area"}
                                            className="p-2.5 rounded-xl border bg-white flex flex-col items-center shrink-0 qr-code-svg-box"
                                            style={{ borderColor: "var(--app-border)" }}
                                        >
                                            <QRCodeSVG
                                                value={bagQrEncodedPayload}
                                                size={128}
                                                level="M"
                                                marginSize={3}
                                                bgColor="#FFFFFF"
                                                fgColor="#000000"
                                            />
                                            <span className="mt-1 font-mono text-[10px] font-bold text-slate-800 screen-only-metadata">
                                                {formData.ScanCode}
                                            </span>
                                        </div>

                                        <div className="flex-1 min-w-0 space-y-1 text-xs w-full">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>Scan Code:</span>
                                                <span className="font-mono font-bold break-all" style={{ color: "var(--app-primary)" }}>
                                                    {formData.ScanCode || "-"}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>Category:</span>
                                                {Number(formData.CategoryId) > 0 && <CategorySwatch color={categoryColorCode} />}
                                                <span className="font-medium">{categoryDisplayName}</span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>Status:</span>
                                                <span className="font-semibold">{editMeta.statusCode || "COMBINED"}</span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>Info:</span>
                                                <span>{editMeta.statusDescription || "Combined in bag in storage room."}</span>
                                            </div>
                                            <div className="pt-1.5 flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => triggerPrintQr("modal")}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition hover:opacity-85 shadow-sm"
                                                    style={{
                                                        borderColor: "var(--app-primary)",
                                                        color: "var(--app-primary)",
                                                        background: "color-mix(in srgb, var(--app-primary) 10%, var(--app-content-bg))",
                                                    }}
                                                >
                                                    <FontAwesomeIcon icon={faPrint} /> Print QR Code
                                                </button>
                                                {hasPrintedQr && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                                                        <FontAwesomeIcon icon={faCheckCircle} /> QR Printed
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Block 3: Action Buttons (BtnCancel & BtnProceedAndSave) */}
                                    <div
                                        className="mt-auto flex flex-wrap items-center justify-end gap-2.5 border-t pt-3"
                                        style={{ borderColor: "var(--app-border)" }}
                                    >
                                        <button
                                            id="BtnCancel"
                                            name="BtnCancel"
                                            type="button"
                                            onClick={() => setIsPopupOpen(false)}
                                            className="h-10 inline-flex items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition hover:opacity-80"
                                            style={{
                                                borderColor: "var(--app-border)",
                                                color: "var(--app-text)",
                                                background: "var(--app-page-bg)",
                                            }}
                                        >
                                            <FontAwesomeIcon icon={faBan} />
                                            <span>Cancel</span>
                                        </button>

                                        <button
                                            id="BtnProceedAndSave"
                                            name="BtnProceedAndSave"
                                            type="submit"
                                            disabled={saving}
                                            className="h-10 inline-flex items-center gap-2 rounded-lg px-5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                                            style={{ background: "#059669" }}
                                        >
                                            <FontAwesomeIcon icon={faSave} />
                                            <span>{saving ? "Saving..." : isEditing ? "Proceed & Update" : "Proceed & Save"}</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* BtnCRUIDAddNew Edit-Mode Confirmation Dialog (Default Focus = No) */}
            {confirmSwitchAddDialog && (
                <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 overflow-y-auto" style={{ background: "var(--app-overlay-bg, rgba(0,0,0,0.6))" }}>
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-5 my-auto"
                        style={{ background: "var(--app-content-bg)", color: "var(--app-text)", borderColor: "var(--app-border)" }}
                    >
                        <div className="flex flex-col items-center text-center space-y-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-sm" style={{ background: "color-mix(in srgb, #d97706 15%, var(--app-content-bg))", color: "#d97706" }}>
                                <FontAwesomeIcon icon={faExclamationTriangle} className="text-xl" />
                            </span>
                            <h3 className="text-base font-bold" style={{ color: "var(--app-text)" }}>
                                You are in Edit mode. Are you sure to stop Editing and start new bag entry?
                            </h3>
                        </div>
                        <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: "var(--app-border)" }}>
                            <button
                                ref={defaultNoSwitchRef}
                                type="button"
                                autoFocus
                                onClick={() => setConfirmSwitchAddDialog(false)}
                                className="flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold shadow-sm transition hover:opacity-85 focus-visible:ring-2"
                                style={{ borderColor: "var(--app-primary)", color: "var(--app-text)", background: "var(--app-page-bg)", "--tw-ring-color": "var(--app-focus-ring)" }}
                            >
                                <FontAwesomeIcon icon={faBan} /> No
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmSwitchToAdd}
                                className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
                                style={{ background: "var(--app-primary)" }}
                            >
                                <FontAwesomeIcon icon={faCheck} /> Yes
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Save Confirmation Dialog */}
            {confirmSaveDialog && (
                <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 overflow-y-auto" style={{ background: "var(--app-overlay-bg, rgba(0,0,0,0.6))" }}>
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl space-y-4 my-auto"
                        style={{ background: "var(--app-content-bg)", color: "var(--app-text)", borderColor: "var(--app-border)" }}
                    >
                        <div className="flex flex-col items-center text-center space-y-2.5">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-sm" style={{ background: "color-mix(in srgb, #d97706 15%, var(--app-content-bg))", color: "#d97706" }}>
                                <FontAwesomeIcon icon={faExclamationTriangle} className="text-xl" />
                            </span>
                            <h3 className="text-base font-bold uppercase tracking-wide" style={{ color: "#d97706" }}>
                                Confirm Combined Bag QR & Save
                            </h3>
                            <p className="text-xs sm:text-sm" style={{ color: "var(--app-text)" }}>
                                Confirm that the Combined Bag QR label is printed and attached, and you are combining{" "}
                                <strong>{selectedPackageIds.length}</strong> package(s) into this <strong>{categoryDisplayName}</strong> bag.
                            </p>
                        </div>

                        <div className="rounded-xl border p-3 text-xs space-y-1" style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}>
                            <p><span className="font-semibold">Scan Code / Tag:</span> <span className="font-mono">{formData.ScanCode}</span></p>
                            <p><span className="font-semibold">Waste Category:</span> {categoryDisplayName}</p>
                            <p><span className="font-semibold">Waste Types:</span> {selectedWasteTypeNames.join(", ") || "-"}</p>
                            <p><span className="font-semibold">Volume:</span> {volumeDisplay}</p>
                            <p><span className="font-semibold">Status:</span> COMBINED (11)</p>
                        </div>

                        <div className="flex flex-wrap justify-end items-center gap-2 pt-3 border-t" style={{ borderColor: "var(--app-border)" }}>
                            <button
                                type="button"
                                onClick={() => {
                                    setConfirmSaveDialog(false);
                                    triggerPrintQr("modal");
                                }}
                                className="mr-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
                                style={{ borderColor: "var(--app-primary)", color: "var(--app-primary)" }}
                            >
                                <FontAwesomeIcon icon={faPrint} /> Print QR Label
                            </button>
                            <button
                                type="button"
                                autoFocus
                                onClick={() => setConfirmSaveDialog(false)}
                                className="flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold"
                                style={{ borderColor: "var(--app-border)", color: "var(--app-text)", background: "var(--app-page-bg)" }}
                            >
                                <FontAwesomeIcon icon={faBan} /> No (Cancel)
                            </button>
                            <button
                                type="button"
                                onClick={executeConfirmedSave}
                                className="flex items-center gap-1.5 rounded-lg px-5 py-2 text-sm font-semibold text-white shadow-sm"
                                style={{ background: "#059669" }}
                            >
                                <FontAwesomeIcon icon={faSave} /> Yes (Proceed & Save)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Reprint QR Code Modal */}
            {reprintModalData && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 overflow-y-auto" style={{ background: "var(--app-overlay-bg, rgba(0,0,0,0.6))" }}>
                    <div
                        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 my-auto"
                        style={{ background: "var(--app-content-bg)", color: "var(--app-text)", borderColor: "var(--app-border)" }}
                    >
                        <div className="flex justify-between items-center border-b pb-3 no-print" style={{ borderColor: "var(--app-border)" }}>
                            <h3 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--app-primary)" }}>
                                <FontAwesomeIcon icon={faQrcode} /> Combined Bag QR Code
                            </h3>
                            <button onClick={() => setReprintModalData(null)} className="opacity-70 hover:opacity-100">
                                <FontAwesomeIcon icon={faXmark} />
                            </button>
                        </div>

                        <div
                            id={activePrintArea === "reprint" ? "printable-qr-area" : "reprint-preview-area"}
                            className="p-4 rounded-xl border flex flex-col items-center text-center space-y-3"
                            style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}
                        >
                            <div className="p-2 bg-white rounded-lg shadow-sm border inline-block qr-code-svg-box">
                                <QRCodeSVG
                                    value={reprintModalData.qrPayload || reprintModalData.scanCode || "BMW-BAG"}
                                    size={140}
                                    level="M"
                                    marginSize={4}
                                    bgColor="#FFFFFF"
                                    fgColor="#000000"
                                />
                            </div>
                            <p className="font-mono text-xs font-bold screen-only-metadata" style={{ color: "var(--app-primary)" }}>
                                {reprintModalData.scanCode}
                            </p>
                            <div className="text-left w-full text-xs space-y-1 border-t pt-2 screen-only-metadata" style={{ borderColor: "var(--app-border)" }}>
                                <p><span className="font-semibold">Tag:</span> {reprintModalData.tag}</p>
                                <p><span className="font-semibold">Waste Category:</span> {reprintModalData.catName}</p>
                                <p><span className="font-semibold">Volume:</span> {reprintModalData.volume}</p>
                                <p><span className="font-semibold">Status:</span> {reprintModalData.status}</p>
                                <p><span className="font-semibold">Info:</span> {reprintModalData.info}</p>
                            </div>
                        </div>

                        <div className="flex justify-center gap-2 pt-2 no-print">
                            <button
                                type="button"
                                onClick={() => triggerPrintQr("reprint")}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition hover:opacity-80 shadow-sm"
                                style={{ borderColor: "var(--app-primary)", color: "var(--app-primary)", background: "color-mix(in srgb, var(--app-primary) 10%, var(--app-content-bg))" }}
                            >
                                <FontAwesomeIcon icon={faPrint} /> Print Label
                            </button>
                            <button
                                type="button"
                                onClick={() => setReprintModalData(null)}
                                className="px-4 py-2 rounded-lg text-sm font-medium border transition hover:opacity-80"
                                style={{ borderColor: "var(--app-border)", color: "var(--app-text)" }}
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirm Delete Dialog */}
            {confirmDeleteRecord && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 overflow-y-auto" style={{ background: "var(--app-overlay-bg)" }}>
                    <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4" style={{ background: "var(--app-content-bg)", color: "var(--app-text)", borderColor: "var(--app-border)" }}>
                        <h3 className="text-lg font-bold flex items-center gap-2" style={{ color: "#dc2626" }}>
                            <FontAwesomeIcon icon={faTrashAlt} /> Confirm Deletion
                        </h3>
                        <p className="text-sm">Are you sure you want to delete this Combined Bag record?</p>
                        <div className="rounded-xl border p-3 text-xs space-y-1" style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}>
                            {parseDelimitedCell(confirmDeleteRecord.Waste ?? confirmDeleteRecord.waste).map((item, idx) => (
                                <div key={`del-bw-${idx}`} className="flex gap-1">
                                    <span className="font-semibold" style={{ color: "var(--app-muted-text)" }}>{item.label}:</span>
                                    <span className="font-medium">{item.value}</span>
                                </div>
                            ))}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" className="rounded-lg border px-4 py-2 text-sm" style={{ borderColor: "var(--app-border)", color: "var(--app-text)" }} onClick={() => setConfirmDeleteRecord(null)}>
                                No
                            </button>
                            <button type="button" className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: "#b91c1c" }} onClick={handleDeleteRecord}>
                                Yes, Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {errorDialog && (
                <ErrorDialog
                    message={errorDialog.message}
                    operation={errorDialog.operation}
                    onClose={closeErrorDialog}
                />
            )}

            {/* Print Isolation CSS matching Packaging.jsx 50mm x 30mm label */}
            <style dangerouslySetInnerHTML={{
                __html: `
                @page {
                    size: 50mm 30mm;
                    margin: 0;
                }
                @media print {
                    html, body {
                        width: 50mm;
                        height: 30mm;
                        margin: 0 !important;
                        padding: 0 !important;
                        background: #ffffff !important;
                        overflow: hidden !important;
                    }
                    body * {
                        visibility: hidden !important;
                    }
                    #printable-qr-area, #printable-qr-area * {
                        visibility: visible !important;
                    }
                    .screen-only-metadata {
                        display: none !important;
                    }
                    #printable-qr-area {
                        position: fixed !important;
                        left: 0 !important;
                        top: 0 !important;
                        width: 50mm !important;
                        height: 30mm !important;
                        margin: 0 !important;
                        border: none !important;
                        background: #ffffff !important;
                        box-shadow: none !important;
                        display: flex !important;
                        flex-direction: column !important;
                        align-items: center !important;
                        justify-content: center !important;
                        padding: 1.5mm !important;
                        page-break-after: avoid !important;
                        page-break-before: avoid !important;
                        page-break-inside: avoid !important;
                    }
                    #printable-qr-area .qr-code-svg-box {
                        padding: 0.5mm !important;
                        background: #ffffff !important;
                        border: none !important;
                    }
                }
            `}} />
        </section>
    );
};

/*
  Theme-Native Multi-Select CheckList Box (LstWasteType & LstUnit)
*/
function MultiSelectChecklist({
    name,
    label,
    required = false,
    items,
    selectedIds,
    getId,
    getLabel,
    getSubtitle,
    loading = false,
    hasError = false,
    emptyText = "No items available.",
    onChange,
    onFocus,
}) {
    const selectedSet = useMemo(() => new Set(selectedIds.map(Number)), [selectedIds]);
    const allSelected = items.length > 0 && items.every((item) => selectedSet.has(getId(item)));

    const toggleItem = (id) => {
        if (selectedSet.has(id)) {
            onChange(selectedIds.filter((v) => Number(v) !== id));
        } else {
            onChange([...selectedIds, id]);
        }
    };

    const toggleAll = () => {
        if (allSelected) {
            onChange([]);
        } else {
            onChange(items.map((item) => getId(item)));
        }
    };

    return (
        <div className="flex flex-col h-full min-h-0" onFocus={onFocus}>
            <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold uppercase" style={{ color: "var(--app-muted-text)" }}>
                    {label} {required && <span style={{ color: "#dc2626" }}>*</span>}
                    <span
                        className="ml-1.5 inline-block rounded-full px-1.5 py-0.2 text-[10px] font-bold"
                        style={{
                            background: "color-mix(in srgb, var(--app-primary) 14%, var(--app-content-bg))",
                            color: "var(--app-primary)",
                        }}
                    >
                        {selectedIds.length}
                    </span>
                </label>

                {items.length > 0 && (
                    <button
                        type="button"
                        onClick={toggleAll}
                        className="text-[11px] font-semibold hover:underline"
                        style={{ color: "var(--app-primary)" }}
                    >
                        {allSelected ? "Clear All" : "Select All"}
                    </button>
                )}
            </div>

            <div
                id={name}
                data-name={name}
                role="listbox"
                aria-multiselectable="true"
                aria-label={label}
                tabIndex={0}
                className="flex-1 min-h-[115px] max-h-44 lg:max-h-none overflow-y-auto rounded-lg border p-1 space-y-0.5 outline-none focus-visible:ring-2"
                style={{
                    background: "var(--app-input-bg, var(--app-content-bg))",
                    borderColor: hasError ? "#dc2626" : "var(--app-border)",
                    "--tw-ring-color": "var(--app-focus-ring)",
                }}
            >
                {loading ? (
                    <div className="p-3 text-center text-xs" style={{ color: "var(--app-muted-text)" }}>
                        Loading {label.toLowerCase()}...
                    </div>
                ) : items.length === 0 ? (
                    <div className="p-3 text-center text-xs" style={{ color: "var(--app-muted-text)" }}>
                        {emptyText}
                    </div>
                ) : (
                    items.map((item) => {
                        const id = getId(item);
                        const title = getLabel(item);
                        const subtitle = getSubtitle?.(item);
                        const checked = selectedSet.has(id);
                        return (
                            <label
                                key={`${name}-${id}`}
                                role="option"
                                aria-selected={checked}
                                title={subtitle || title}
                                className="flex items-start gap-2 rounded-md px-2 py-1.5 text-xs cursor-pointer transition hover:opacity-90"
                                style={{
                                    background: checked
                                        ? "color-mix(in srgb, var(--app-primary) 12%, var(--app-content-bg))"
                                        : "transparent",
                                    color: "var(--app-text)",
                                }}
                            >
                                <input
                                    type="checkbox"
                                    name={`${name}[]`}
                                    value={id}
                                    checked={checked}
                                    onChange={() => toggleItem(id)}
                                    className="sr-only"
                                />
                                <FontAwesomeIcon
                                    icon={checked ? faCheckSquare : faSquare}
                                    className="mt-0.5 text-sm shrink-0"
                                    style={{ color: checked ? "var(--app-primary)" : "var(--app-muted-text)" }}
                                />
                                <span className="leading-snug font-medium break-words">{title}</span>
                            </label>
                        );
                    })
                )}
            </div>
        </div>
    );
}

/*
  DrpWasteCategory Picker matching Packaging.jsx (handles SQL row 0 cleanly)
*/
function CategoryPicker({ name = "DrpWasteCategory", value, categories, hasError, onChange, onFocus, onBlur }) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef(null);

    const normalizedCategories = useMemo(
        () => categories.filter((c) => Number(c.WasteCategoryId ?? c.wasteCategoryId ?? 0) > 0),
        [categories]
    );
    const zeroRow = useMemo(
        () => categories.find((c) => Number(c.WasteCategoryId ?? c.wasteCategoryId ?? -1) === 0),
        [categories]
    );
    const defaultLabel = zeroRow?.WasteCategoryName ?? zeroRow?.wasteCategoryName ?? "Select Waste Category";

    const selectedCatId = Number(value || 0);
    const selected = normalizedCategories.find(
        (category) => Number(category.WasteCategoryId ?? category.wasteCategoryId) === selectedCatId
    );

    useEffect(() => {
        function onDocumentMouseDown(event) {
            if (!rootRef.current?.contains(event.target) && open) {
                setOpen(false);
                onBlur?.(value);
            }
        }
        function onDocumentKeyDown(event) {
            if (event.key === "Escape" && open) {
                setOpen(false);
                onBlur?.(value);
            }
        }
        document.addEventListener("mousedown", onDocumentMouseDown);
        document.addEventListener("keydown", onDocumentKeyDown);
        return () => {
            document.removeEventListener("mousedown", onDocumentMouseDown);
            document.removeEventListener("keydown", onDocumentKeyDown);
        };
    }, [open, value, onBlur]);

    function handleSelect(nextVal) {
        onChange(nextVal);
        setOpen(false);
        onBlur?.(nextVal);
    }

    const selectedName = selected?.WasteCategoryName ?? selected?.wasteCategoryName ?? defaultLabel;
    const selectedColor = selected?.WasteCategoryColorCode ?? selected?.wasteCategoryColorCode;

    return (
        <div ref={rootRef} className="relative">
            <button
                id={name}
                name={name}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                onFocus={onFocus}
                className="flex h-10 w-full cursor-pointer items-center justify-between rounded-lg border px-3 text-left text-sm transition-colors duration-150 outline-none"
                style={{
                    background: "var(--app-input-bg, var(--app-content-bg))",
                    color: "var(--app-text)",
                    borderColor: hasError ? "#dc2626" : open ? "var(--app-primary)" : "var(--app-border)",
                }}
                onClick={() => setOpen((current) => !current)}
            >
                <div className="flex items-center gap-2 truncate flex-1">
                    {selected && <CategorySwatch color={selectedColor} />}
                    <span className="truncate">{selected ? selectedName : defaultLabel}</span>
                </div>
                <FontAwesomeIcon icon={faChevronDown} className="text-xs opacity-60 shrink-0 ml-2" />
            </button>
            {open && (
                <div
                    role="listbox"
                    className="absolute left-0 right-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-lg border p-1 shadow-xl"
                    style={{ background: "var(--app-content-bg)", borderColor: "var(--app-border)" }}
                >
                    <button
                        type="button"
                        role="option"
                        aria-selected={!selected}
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition hover:opacity-80"
                        style={{ color: "var(--app-muted-text)" }}
                        onClick={() => handleSelect(0)}
                    >
                        {defaultLabel}
                    </button>
                    {normalizedCategories.map((category) => {
                        const catId = Number(category.WasteCategoryId ?? category.wasteCategoryId);
                        const catName = category.WasteCategoryName ?? category.wasteCategoryName;
                        const catColor = category.WasteCategoryColorCode ?? category.wasteCategoryColorCode;
                        return (
                            <button
                                type="button"
                                role="option"
                                aria-selected={catId === selectedCatId}
                                key={catId}
                                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition hover:opacity-80"
                                style={{
                                    color: "var(--app-text)",
                                    background:
                                        catId === selectedCatId
                                            ? "color-mix(in srgb, var(--app-primary) 12%, var(--app-content-bg))"
                                            : "transparent",
                                }}
                                onClick={() => handleSelect(catId)}
                            >
                                <CategorySwatch color={catColor} />
                                <span className="truncate">{catName}</span>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

function CategorySwatch({ color }) {
    return (
        <span
            aria-hidden="true"
            title={color || undefined}
            className="inline-block h-4 w-4 shrink-0 rounded border shadow-sm"
            style={{
                background: color || "var(--app-muted-text)",
                borderColor: color === "#F8FAFC" ? "var(--app-border)" : color || "var(--app-border)",
            }}
        />
    );
}

function ValidationPopover({ message }) {
    return (
        <div
            className="absolute -top-9 left-2 z-50 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold shadow-lg animate-bounce pointer-events-none"
            style={{
                background: "#dc2626",
                color: "#ffffff",
                boxShadow: "0 4px 12px rgba(220, 38, 38, 0.3)",
            }}
        >
            <FontAwesomeIcon icon={faExclamationCircle} className="text-xs" />
            <span>{message}</span>
            <div className="absolute left-4 -bottom-1 h-2 w-2 rotate-45" style={{ background: "#dc2626" }} />
        </div>
    );
}

function TransactionNotice({ notification, onDismiss }) {
    const [closing, setClosing] = useState(false);

    useEffect(() => {
        setClosing(false);
        const closeTimer = window.setTimeout(() => setClosing(true), 4500);
        const dismissTimer = window.setTimeout(onDismiss, 5000);
        return () => {
            window.clearTimeout(closeTimer);
            window.clearTimeout(dismissTimer);
        };
    }, [notification, onDismiss]);

    const accent = notification.type === "success" ? "#15803d" : "#b91c1c";

    return (
        <div
            role="status"
            aria-live="polite"
            className={`transaction-notice fixed right-4 top-4 z-[100] flex w-max max-w-[calc(100vw-2rem)] flex-col items-center gap-1 rounded-xl border p-3 pt-3 text-center text-base shadow-2xl transition-all duration-300 ${closing ? "opacity-0 translate-x-4" : "opacity-100 translate-x-0"}`}
            style={{
                background: "var(--app-content-bg)",
                color: accent,
                borderColor: accent,
            }}
        >
            <span className="transaction-notice-icon">
                <FontAwesomeIcon icon={notification.icon || (notification.type === "success" ? faCheck : faXmark)} />
            </span>
            <span className="transaction-notice-message font-semibold text-sm">{notification.message}</span>
        </div>
    );
}

function ErrorDialog({ message, operation, onClose }) {
    const [recipient, setRecipient] = useState("");
    const [copied, setCopied] = useState(false);
    const [sending, setSending] = useState(false);
    const [sendMessage, setSendMessage] = useState("");

    async function copy() {
        await navigator.clipboard?.writeText(message);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
    }

    async function sendDetails(event) {
        event.preventDefault();
        if (!recipient.trim() || sending) return;
        setSending(true);
        setSendMessage("");
        try {
            const response = await fetch(`${API_BASE_URL}/api/support/email/error-details`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: recipient.trim(), errorMessage: message, screen: "Combined Bag Packaging", route: window.location.pathname, operation }),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.message || "The error details email could not be sent.");
            setSendMessage("Error details sent successfully.");
        } catch (sendError) {
            setSendMessage(sendError.message);
        } finally {
            setSending(false);
        }
    }

    return (
        <div className="fixed inset-0 z-[95] flex items-center justify-center overflow-y-auto p-4" style={{ background: "var(--app-overlay-bg)" }}>
            <div role="alertdialog" aria-modal="true" className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl" style={{ background: "var(--app-content-bg)", color: "var(--app-text)", borderColor: "var(--app-border)" }}>
                <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: "color-mix(in srgb, var(--app-primary) 15%, var(--app-content-bg))", color: "var(--app-primary)" }}>
                        <FontAwesomeIcon icon={faXmark} />
                    </span>
                    <div>
                        <h3 className="text-lg font-bold" style={{ color: "var(--app-primary)" }}>Operation failed</h3>
                        <p className="mt-1 text-sm" style={{ color: "var(--app-muted-text)" }}>Review the details below or send them to support.</p>
                    </div>
                </div>
                <div className="mt-4 rounded-xl border p-3" style={{ background: "var(--app-page-bg)", borderColor: "var(--app-border)" }}>
                    <p className="break-words whitespace-pre-wrap text-sm">{message}</p>
                </div>
                <form onSubmit={sendDetails} className="mt-4">
                    <label className="block text-sm font-semibold">
                        Send details to email
                        <input type="email" required value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="recipient@example.com" className="mt-2 h-11 w-full rounded-lg border px-3 font-normal outline-none focus-visible:ring-2" style={{ background: "var(--app-input-bg)", color: "var(--app-text)", borderColor: "var(--app-input-border)", "--tw-ring-color": "var(--app-focus-ring)" }} />
                    </label>
                    {sendMessage && <p className="mt-2 text-sm font-semibold" style={{ color: "var(--app-primary)" }}>{sendMessage}</p>}
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                        <button type="button" className="flex items-center gap-2 rounded-lg border px-4 py-2" style={{ borderColor: "var(--app-border)", color: "var(--app-text)" }} onClick={copy}>
                            <FontAwesomeIcon icon={faClipboard} />{copied ? "Copied !!!" : "Copy"}
                        </button>
                        <button type="submit" disabled={sending} className="flex items-center gap-2 rounded-lg px-4 py-2 font-semibold disabled:opacity-60" style={{ background: "var(--app-primary)", color: "var(--app-sidebar-active-text)" }}>
                            <FontAwesomeIcon icon={faEnvelope} />{sending ? "Sending..." : "Email"}
                        </button>
                        <button type="button" className="flex items-center gap-2 rounded-lg border px-4 py-2" style={{ borderColor: "var(--app-border)", color: "var(--app-text)" }} onClick={onClose}>
                            <FontAwesomeIcon icon={faXmark} />Close
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

function normalizeErrorMessage(message) {
    const lines = String(message ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const uniqueLines = [...new Set(lines)];
    return uniqueLines.join("\n") || "The operation could not be completed.";
}

function ExportButton({ icon, label, onClick }) {
    return (
        <button type="button" className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition hover:opacity-80" style={{ borderColor: "var(--app-border)", color: "var(--app-text)" }} onClick={onClick}>
            <FontAwesomeIcon icon={icon} />{label}
        </button>
    );
}

function IconButton({ icon, label, variant = "default", onClick }) {
    const isDelete = variant === "delete";
    const isEdit = variant === "edit";
    const accentColor = isDelete ? "#dc2626" : isEdit ? "var(--app-primary)" : "var(--app-text)";
    const bgColor = isDelete
        ? "color-mix(in srgb, #dc2626 10%, var(--app-content-bg))"
        : isEdit
            ? "color-mix(in srgb, var(--app-primary) 10%, var(--app-content-bg))"
            : "color-mix(in srgb, var(--app-text) 5%, var(--app-content-bg))";
    const borderColor = isDelete
        ? "color-mix(in srgb, #dc2626 28%, var(--app-border))"
        : isEdit
            ? "color-mix(in srgb, var(--app-primary) 28%, var(--app-border))"
            : "var(--app-border)";

    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-sm transition-all duration-150 hover:scale-105 hover:shadow-sm active:scale-95 focus-visible:outline-none focus-visible:ring-2"
            style={{
                color: accentColor,
                background: bgColor,
                borderColor: borderColor,
                "--tw-ring-color": isDelete ? "#dc2626" : "var(--app-focus-ring)",
            }}
            onClick={onClick}
        >
            <FontAwesomeIcon icon={icon} />
        </button>
    );
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function csvCell(value) {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csvText(rows, columns) {
    return [columns.map(([name]) => csvCell(name)).join(","), ...rows.map((row) => columns.map(([, value]) => csvCell(value(row))).join(","))].join("\r\n");
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default BMWBag;
