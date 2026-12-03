import React, { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  FormGroup,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import { useAuth } from '../auth/AuthContext';
import { auth } from '../firebaseAuth';
import { addAct, compareActSerialWithInventory, getActs, getActTemplates, getAssets, getSites, updateActContent, voidAct } from '../services/api';
import { uploadFileToStorage } from '../services/storageUpload';
import { generateActPdf } from '../services/actPdf';
import { confirmSignedActPdf } from '../services/actSignedPdf';
import { changeActResponsibility } from '../services/actHandover';
import { ACT_COMPANIES, companyLabel } from '../services/actTemplates';
import { isLegacyActPending } from '../services/actLegacy';
import type { Act, ActDocumentDetails, ActStatus, ActTemplate, Asset, Site, SiteDirector } from '../types';
import { compareSiteNames } from '../utils/sortSites';
import { actAssetAmount } from '../utils/actAssetAmount';
import { actAssetLicense } from '../utils/actAssetLicense';
import { assetAvailableForAct, assetIdsWithActiveActs, assetsForActSite } from '../utils/actAvailability';
import { useAssetTypes } from '../hooks/useAssetTypes';
import { actDeviceType } from '../utils/assetTypes';
import { actCollaborator } from '../utils/actPeople';

const stripUndefinedDeep = (value: any): any => {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    return value
      .map((item) => stripUndefinedDeep(item))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [key, child] of Object.entries(value)) {
      const next = stripUndefinedDeep(child);
      if (next === undefined) continue;
      out[key] = next;
    }
    return out;
  }
  return value;
};

const statusLabel: Record<ActStatus, string> = {
  draft: 'Borrador',
  issued: 'Emitida',
  signed: 'Firmada',
  void: 'Anulada',
};

const statusColor = (status: ActStatus) => {
  switch (status) {
    case 'draft':
      return 'default';
    case 'issued':
      return 'info';
    case 'signed':
      return 'success';
    case 'void':
      return 'error';
    default:
      return 'default';
  }
};

const MAX_ACT_PDF_SIZE = 10 * 1024 * 1024;

const toActSnapshotText = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
};

const isSupportedActSnapshotValue = (value: unknown) => value == null
  || typeof value === 'string'
  || (typeof value === 'number' && Number.isFinite(value));

const createEmptyDocumentDetails = (): ActDocumentDetails => ({
  deviceTypes: { desktop: false, laptop: false, printer: false, tablet: false, cellphone: false, other: false },
  standardSoftware: { office365: false, antivirus: false, adobeReader: false, sevenZip: false, chrome: false, mozilla: false },
  requestedSoftware: { tns: false, tipificador: false, progsalud: false, ccleaner: false, ipscan: false, anydesk: false },
  discountSources: { fees: false, salary: false, benefits: false },
  partyType: 'employee',
});

const deviceTypeOptions: Array<{ key: keyof ActDocumentDetails['deviceTypes']; label: string }> = [
  { key: 'desktop', label: 'Desktop' },
  { key: 'laptop', label: 'Laptop' },
  { key: 'printer', label: 'Impresora' },
  { key: 'tablet', label: 'Tablet' },
  { key: 'cellphone', label: 'Celular' },
  { key: 'other', label: 'Otro tipo' },
];

const standardSoftwareOptions: Array<{ key: keyof ActDocumentDetails['standardSoftware']; label: string }> = [
  { key: 'office365', label: 'Microsoft Office 365' },
  { key: 'antivirus', label: 'Antivirus' },
  { key: 'adobeReader', label: 'Adobe Reader' },
  { key: 'sevenZip', label: 'Compresor 7 Zip' },
  { key: 'chrome', label: 'Explorador Chrome' },
  { key: 'mozilla', label: 'Explorador Mozilla' },
];

const requestedSoftwareOptions: Array<{ key: keyof ActDocumentDetails['requestedSoftware']; label: string }> = [
  { key: 'tns', label: 'TNS' },
  { key: 'tipificador', label: 'Tipificador' },
  { key: 'progsalud', label: 'Progsalud' },
  { key: 'ccleaner', label: 'CCleaner' },
  { key: 'ipscan', label: 'IPScan' },
  { key: 'anydesk', label: 'AnyDesk' },
];

const Acts = () => {
  const { role, profile } = useAuth();
  const [searchParams] = useSearchParams();
  const theme = useTheme();
  const canWrite = role === 'admin' || role === 'tech';
  const { types: assetTypes, ready: assetTypesReady, error: assetTypesError } = useAssetTypes();

  const [acts, setActs] = useState<Act[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [templates, setTemplates] = useState<ActTemplate[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterText, setFilterText] = useState(() => searchParams.get('buscar') || '');
  const [filterStatus, setFilterStatus] = useState<ActStatus | ''>('');
  const [filterSiteId, setFilterSiteId] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editingAct, setEditingAct] = useState<Act | null>(null);
  const [checkingSerial, setCheckingSerial] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [createCompanyId, setCreateCompanyId] = useState('');
  const [createSiteId, setCreateSiteId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPosition, setRecipientPosition] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientDocument, setRecipientDocument] = useState('');
  const [recipientArea, setRecipientArea] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientExtension, setRecipientExtension] = useState('');
  const [recipientNetworkUser, setRecipientNetworkUser] = useState('');
  const [director, setDirector] = useState<SiteDirector>({});
  const [observations, setObservations] = useState('');
  const [documentDetails, setDocumentDetails] = useState<ActDocumentDetails>(createEmptyDocumentDetails);
  const sharedEquipment = (documentDetails.discountSignatureCount ?? 1) > 1;

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadAct, setUploadAct] = useState<Act | null>(null);
  const [uploadMode, setUploadMode] = useState<'signed' | 'replace_signed'>('signed');
  const [replacementReason, setReplacementReason] = useState('');
  const [generatingActId, setGeneratingActId] = useState<string | null>(null);
  const [handoverAct, setHandoverAct] = useState<Act | null>(null);
  const [handoverRecipient, setHandoverRecipient] = useState({ fullName: '', position: '', documentNumber: '', email: '', area: '', phone: '', extension: '', networkUser: '' });
  const [handoverDate, setHandoverDate] = useState('');
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Act | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'info' | 'warning' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  const load = async () => {
    setLoading(true);
    const [a, s, ac, t] = await Promise.all([getAssets(), getSites(), getActs(), getActTemplates()]);
    setAssets(a);
    setSites(s);
    setActs(ac);
    setTemplates(t);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const selectedAsset = useMemo(() => assets.find((a) => a.id === assetId) || null, [assets, assetId]);
  const selectedSite = useMemo(() => sites.find((s) => s.id === createSiteId) || null, [sites, createSiteId]);
  const selectedTemplate = useMemo(
    () => templates.find((template) => template.companyId === createCompanyId) || null,
    [templates, createCompanyId]
  );
  const sitesForCreateCompany = useMemo(
    () => sites.filter((site) => site.companyId === createCompanyId).sort(compareSiteNames),
    [sites, createCompanyId]
  );
  const availableCompanies = useMemo(
    () => ACT_COMPANIES.filter((company) => sites.some((site) => site.companyId === company.id)),
    [sites]
  );
  const occupiedAssetIds = useMemo(() => assetIdsWithActiveActs(acts), [acts]);
  const assetsForCreateSite = useMemo(
    () => assetsForActSite(assets, occupiedAssetIds, createSiteId, editingAct?.assetId)
      .sort((a, b) => String(a.fixedAssetId).localeCompare(String(b.fixedAssetId))),
    [assets, createSiteId, editingAct?.assetId, occupiedAssetIds]
  );

  const filteredActs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return acts.filter((act) => {
      if (filterStatus && act.status !== filterStatus) return false;
      if (filterSiteId && act.siteId !== filterSiteId) return false;
      if (!q) return true;
      const assetCode = String(act.fixedAssetIdSnapshot || '').toLowerCase();
      const person = String(act.recipient?.fullName || '').toLowerCase();
      return assetCode.includes(q) || person.includes(q) || String(act.companyId || '').toLowerCase().includes(q);
    });
  }, [acts, filterText, filterStatus, filterSiteId]);

  const openCreate = async () => {
    setCheckingAvailability(true);
    try {
      setActs(await getActs({ requireServer: true }));
    } catch {
      setSnackbar({ open: true, message: 'No se pudieron verificar las actas existentes. Revisa tu conexión e inténtalo de nuevo.', severity: 'error' });
      return;
    } finally {
      setCheckingAvailability(false);
    }
    setEditingAct(null);
    setEditReason('');
    setCreateCompanyId('');
    setCreateSiteId('');
    setAssetId('');
    setRecipientName('');
    setRecipientPosition('');
    setRecipientEmail('');
    setRecipientDocument('');
    setRecipientArea('');
    setRecipientPhone('');
    setRecipientExtension('');
    setRecipientNetworkUser('');
    setDirector({});
    setObservations('');
    setDocumentDetails(createEmptyDocumentDetails());
    setCreateOpen(true);
  };

  const openEdit = (act: Act) => {
    if (!canWrite || isLegacyActPending(act) || !['draft', 'issued'].includes(act.status)) return;
    const defaults = createEmptyDocumentDetails();
    const details = act.documentDetails || defaults;
    const savedEmployee = (details.discountSignatureCount ?? 1) > 1 ? undefined : act.recipient;
    setEditingAct(act);
    setEditReason('');
    setCreateCompanyId(act.companyId);
    setCreateSiteId(act.siteId);
    setAssetId(act.assetId);
    setRecipientName(savedEmployee?.fullName || '');
    setRecipientPosition(savedEmployee?.position || '');
    setRecipientEmail(savedEmployee?.email || '');
    setRecipientDocument(savedEmployee?.documentNumber || '');
    setRecipientArea(savedEmployee?.area || '');
    setRecipientPhone(savedEmployee?.phone || '');
    setRecipientExtension(savedEmployee?.extension || '');
    setRecipientNetworkUser(savedEmployee?.networkUser || '');
    const savedDirector = act.documentDetails?.directorSnapshot;
    setDirector((details.discountSignatureCount ?? 1) > 1 && savedDirector?.fullName
      && savedDirector.fullName === act.recipient?.fullName
      ? { ...act.recipient, ...savedDirector } : { ...savedDirector });
    setObservations(act.observations || '');
    setDocumentDetails({
      ...defaults,
      ...details,
      deviceTypes: { ...defaults.deviceTypes, ...details.deviceTypes },
      standardSoftware: { ...defaults.standardSoftware, ...details.standardSoftware },
      requestedSoftware: { ...defaults.requestedSoftware, ...details.requestedSoftware },
      discountSources: { ...defaults.discountSources, ...details.discountSources },
    });
    setCreateOpen(true);
  };

  const compareSerial = async () => {
    if (!editingAct || checkingSerial || creating) return;
    setCheckingSerial(true);
    try {
      const comparison = await compareActSerialWithInventory(editingAct);
      if (comparison.before === comparison.after) {
        setSnackbar({ open: true, message: 'El serial del acta ya coincide con Inventario.', severity: 'info' });
        return;
      }
      const notice = editingAct.status === 'issued'
        ? '\nAl guardar la corrección, el acta volverá a borrador y deberás generar un PDF nuevo.' : '';
      if (!window.confirm(`Serial en el acta: ${comparison.before}\nSerial actual en Inventario: ${comparison.after}\n\n¿Actualizar únicamente el serial ahora?${notice}\n\nSe cerrará el formulario; los demás cambios no guardados no se aplicarán.`)) return;
      let reason = 'Actualizar serial desde Inventario';
      if (editingAct.status === 'issued') {
        const input = window.prompt('Indica el motivo de la corrección del serial (mínimo 5 caracteres):');
        if (input === null) return;
        reason = input.trim();
        if (reason.length < 5 || reason.length > 500) {
          setSnackbar({ open: true, message: 'El motivo debe tener entre 5 y 500 caracteres.', severity: 'warning' });
          return;
        }
      }
      await updateActContent(editingAct.id, null, reason, profile?.uid, comparison);
      setCreateOpen(false);
      setEditingAct(null);
      setSnackbar({ open: true, message: editingAct.status === 'issued'
        ? 'Serial actualizado. El acta volvió a borrador; genera un nuevo PDF.'
        : 'Serial del acta actualizado desde Inventario.', severity: 'success' });
      try { await load(); } catch (error) { console.warn('No se pudo actualizar la lista de actas:', error); }
    } catch (error) {
      setSnackbar({ open: true, message: error instanceof Error ? error.message : 'No se pudo consultar el serial en Inventario.', severity: 'error' });
    } finally { setCheckingSerial(false); }
  };

  const handleSaveCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    if (!assetId) {
      setSnackbar({ open: true, message: 'Seleccione un activo.', severity: 'warning' });
      return;
    }
    if (!createCompanyId) {
      setSnackbar({ open: true, message: 'Seleccione la empresa para el acta.', severity: 'warning' });
      return;
    }
    const directorDetails = Object.fromEntries(
      (['fullName', 'position', 'documentNumber', 'email', 'area', 'phone', 'extension', 'networkUser'] as const)
        .map((key) => [key, String(director[key] || '').trim()])
        .filter(([, value]) => value),
    ) as SiteDirector;
    const directorSnapshot = { fullName: directorDetails.fullName || '' };
    const collaborator = actCollaborator(directorDetails, {
      fullName: recipientName.trim(), position: recipientPosition.trim(), documentNumber: recipientDocument.trim(),
      email: recipientEmail.trim() || undefined, area: recipientArea.trim() || undefined,
      phone: recipientPhone.trim() || undefined, extension: recipientExtension.trim() || undefined,
      networkUser: recipientNetworkUser.trim() || undefined,
    }, documentDetails.discountSignatureCount ?? 1);
    if (!directorSnapshot.fullName) {
      setSnackbar({ open: true, message: 'Complete el nombre del director de unidad para esta acta.', severity: 'warning' });
      return;
    }
    if (!collaborator.fullName || !collaborator.position || !collaborator.documentNumber) {
      setSnackbar({ open: true, message: sharedEquipment ? 'Para equipos compartidos completa nombre, cargo y documento del director.' : 'Complete nombre, documento y cargo del colaborador responsable.', severity: 'warning' });
      return;
    }
    const overLimit = [
      [recipientName, 200], [recipientPosition, 150], [recipientDocument, 80], [recipientEmail, 254],
      [recipientArea, 150], [recipientPhone, 80], [recipientExtension, 30], [recipientNetworkUser, 150],
      [directorDetails.fullName || '', 200], [directorDetails.position || '', 150], [directorDetails.documentNumber || '', 80],
      [directorDetails.email || '', 254], [directorDetails.area || '', 150], [directorDetails.phone || '', 80],
      [directorDetails.extension || '', 30], [directorDetails.networkUser || '', 150],
      [observations, 4000], [documentDetails.otherDeviceType || '', 100], [documentDetails.charger || '', 100], [documentDetails.mouse || '', 100],
      [documentDetails.monitor || '', 150], [documentDetails.license || '', 150], [documentDetails.keyboard || '', 100],
      [documentDetails.phoneSerial || '', 100], [documentDetails.phoneImei || '', 100],
      [documentDetails.otherSoftware || '', 1000], [documentDetails.discountAmountWords || '', 300],
      [documentDetails.discountAmountValue || '', 80],
    ].some(([value, max]) => String(value).length > Number(max));
    const otherSoftwareCount = String(documentDetails.otherSoftware || '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean).length;
    if (overLimit || otherSoftwareCount > 6) {
      setSnackbar({ open: true, message: otherSoftwareCount > 6 ? 'Registre máximo 6 programas en “Otro software”.' : 'Hay campos que superan la longitud permitida.', severity: 'warning' });
      return;
    }

    if (editingAct) {
      if (isLegacyActPending(editingAct) || !['draft', 'issued'].includes(editingAct.status)) {
        setSnackbar({ open: true, message: 'Esta acta ya no se puede editar.', severity: 'error' });
        return;
      }
      if (editingAct.status === 'issued' && editReason.trim().length < 5) {
        setSnackbar({ open: true, message: 'Indique un motivo de al menos 5 caracteres para corregir el acta emitida.', severity: 'warning' });
        return;
      }
      try {
        setCreating(true);
        await updateActContent(editingAct.id, stripUndefinedDeep({
          recipient: collaborator,
          observations: observations.trim(),
          documentDetails: {
            ...documentDetails,
            directorSnapshot,
            blankDiscountSigners: true,
            deliveredByName: editingAct.documentDetails?.deliveredByName || profile?.name || '',
          },
        }), editReason, profile?.uid);
        setSnackbar({
          open: true,
          message: editingAct.status === 'issued'
            ? 'Corrección guardada. El acta volvió a borrador; imprime la nueva versión y descarta la copia anterior.'
            : 'Cambios guardados en el borrador.',
          severity: 'success',
        });
        setCreateOpen(false);
        setEditingAct(null);
        await load();
      } catch (error) {
        console.error('Edit act error:', error);
        const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
        setSnackbar({
          open: true,
          message: code === 'permission-denied' && (documentDetails.discountSignatureCount ?? 1) > 1
            ? 'No se pudo guardar la corrección. Verifica los permisos y que las reglas del servidor admitan varias firmas.'
            : error instanceof Error ? error.message : 'No se pudo actualizar el acta.',
          severity: 'error',
        });
      } finally {
        setCreating(false);
      }
      return;
    }

    const asset = assets.find((a) => a.id === assetId);
    if (!asset) {
      setSnackbar({ open: true, message: 'Activo no encontrado.', severity: 'error' });
      return;
    }
    const site = sites.find((s) => s.id === asset.siteId);
    if (!createSiteId || asset.siteId !== createSiteId) {
      setSnackbar({ open: true, message: 'Seleccione una sede y un activo de esa misma sede.', severity: 'warning' });
      return;
    }
    if (!site?.companyId) {
      setSnackbar({ open: true, message: 'La sede no tiene empresa asignada. Configura companyId en Sedes.', severity: 'warning' });
      return;
    }
    if (site.companyId !== createCompanyId) {
      setSnackbar({ open: true, message: 'La empresa seleccionada no corresponde a la sede del activo.', severity: 'error' });
      return;
    }
    if (!selectedTemplate?.nit?.trim()) {
      setSnackbar({ open: true, message: 'Un administrador debe configurar el NIT de la empresa antes de crear el acta.', severity: 'warning' });
      return;
    }
    if (asset.status !== 'asignado' || !asset.currentAssignment?.assignedToName || !asset.currentAssignment?.assignedToPosition || !asset.currentAssignment?.assignedToResponsible) {
      setSnackbar({ open: true, message: 'Solo se pueden crear actas para activos asignados con asignación completa.', severity: 'warning' });
      return;
    }
    const assetSnapshot = {
      type: toActSnapshotText(asset.type),
      brand: toActSnapshotText(asset.brand),
      model: toActSnapshotText(asset.model),
      serial: toActSnapshotText(asset.serial),
      processor: toActSnapshotText(asset.processor),
      ram: toActSnapshotText(asset.ram),
      storage: toActSnapshotText(asset.storage),
      os: toActSnapshotText(asset.os),
    };
    const requiredSnapshotFields: Array<[string, string | undefined, number]> = [
      ['tipo', assetSnapshot.type, 50],
      ['marca', assetSnapshot.brand, 100],
      ['modelo', assetSnapshot.model, 150],
      ['serial', assetSnapshot.serial, 150],
    ];
    const invalidRequiredSnapshot = requiredSnapshotFields.find(([, value, maxLength]) => !value || value.length > maxLength);
    if (invalidRequiredSnapshot) {
      setSnackbar({
        open: true,
        message: `El activo ${asset.fixedAssetId} tiene un dato técnico obligatorio vacío o demasiado largo (${invalidRequiredSnapshot[0]}). Corrígelo en Inventario antes de crear el acta.`,
        severity: 'warning',
      });
      return;
    }
    const optionalSnapshotFields: Array<[string, unknown, string | undefined, number]> = [
      ['procesador', asset.processor, assetSnapshot.processor, 150],
      ['RAM', asset.ram, assetSnapshot.ram, 100],
      ['almacenamiento', asset.storage, assetSnapshot.storage, 100],
      ['sistema operativo', asset.os, assetSnapshot.os, 100],
    ];
    const invalidOptionalSnapshot = optionalSnapshotFields.find(([, original, value, maxLength]) =>
      !isSupportedActSnapshotValue(original) || (value !== undefined && value.length > maxLength));
    if (invalidOptionalSnapshot) {
      setSnackbar({
        open: true,
        message: `El dato de ${invalidOptionalSnapshot[0]} del activo ${asset.fixedAssetId} no tiene un formato válido. Corrígelo en Inventario antes de crear el acta.`,
        severity: 'warning',
      });
      return;
    }
    const assignmentFields: Array<[string, unknown, number]> = [
      ['nombre del responsable', asset.currentAssignment.assignedToName, 200],
      ['cargo del responsable', asset.currentAssignment.assignedToPosition, 150],
      ['responsable de entrega', asset.currentAssignment.assignedToResponsible, 200],
    ];
    const invalidAssignment = assignmentFields.find(([, value, maxLength]) =>
      typeof value !== 'string' || !value.trim() || value.length > maxLength);
    if (invalidAssignment) {
      setSnackbar({
        open: true,
        message: `La asignación actual del activo ${asset.fixedAssetId} tiene un dato inválido (${invalidAssignment[0]}). Corrige la asignación en Inventario y vuelve a intentarlo.`,
        severity: 'warning',
      });
      return;
    }
    if (acts.some((act) => act.assetId === asset.id && act.status !== 'void')) {
      setSnackbar({ open: true, message: 'El activo ya tiene un acta vigente. Anule la anterior antes de crear otra.', severity: 'warning' });
      return;
    }

    try {
      setCreating(true);
      let currentActs: Act[];
      try {
        currentActs = await getActs({ requireServer: true });
      } catch {
        setSnackbar({ open: true, message: 'No se pudieron verificar las actas existentes. No se guardó el acta; revisa tu conexión e inténtalo de nuevo.', severity: 'error' });
        return;
      }
      if (assetIdsWithActiveActs(currentActs).has(asset.id)) {
        setActs(currentActs);
        setAssetId('');
        setDocumentDetails((current) => ({ ...current, license: '', discountAmountWords: '', discountAmountValue: '' }));
        setSnackbar({ open: true, message: 'Este activo ya tiene un acta vigente. La lista se actualizó; seleccione otro activo.', severity: 'warning' });
        return;
      }
      const payload = stripUndefinedDeep({
        assetId: asset.id,
        siteId: asset.siteId,
        companyId: site.companyId,
        templateId: site.companyId,
        templateVersion: selectedTemplate.version || 1,
        companyNitSnapshot: selectedTemplate.nit.trim(),
        fixedAssetIdSnapshot: asset.fixedAssetId,
        assetSnapshot,
        recipient: collaborator,
        observations: observations.trim() || undefined,
        documentDetails: {
          ...documentDetails,
          directorSnapshot,
          blankDiscountSigners: true,
          deliveredByName: profile?.name || '',
        },
        status: 'draft',
        contentRevision: 1,
      }) as Omit<Act, 'id'>;
      await addAct(payload, profile?.uid);
      setSnackbar({ open: true, message: 'Acta creada (borrador).', severity: 'success' });
      setCreateOpen(false);
      await load();
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
      const profileScopeAllowsSite = profile?.accessScope !== 'sites'
        || Boolean(profile.siteIds?.includes(asset.siteId));
      console.error('Create act error:', {
        code,
        siteId: asset.siteId,
        assetId: asset.id,
        fixedAssetId: asset.fixedAssetId,
        diagnostics: {
          authenticated: Boolean(auth.currentUser),
          profileUidMatchesSession: Boolean(auth.currentUser?.uid && auth.currentUser.uid === profile?.uid),
          roleCanCreate: profile?.role === 'admin' || profile?.role === 'tech',
          profileActive: profile?.active !== false,
          profileScopeAllowsSite,
          assetBelongsToSite: asset.siteId === site.id,
          siteCompanyMatchesSelection: site.companyId === createCompanyId,
          assetAssigned: asset.status === 'asignado',
        },
      }, error);
      setSnackbar({
        open: true,
        message: code === 'permission-denied' && (documentDetails.discountSignatureCount ?? 1) > 1
          ? 'No se pudo guardar el acta. Verifica los permisos y que las reglas del servidor admitan varias firmas.'
          : code === 'permission-denied'
          ? `Firestore rechazó el borrador de ${asset.fixedAssetId}. Verifica que tu usuario tenga acceso a ${site.name} y que los datos de sede/asignación sigan vigentes. Si persiste, informa este código de activo al administrador.`
          : 'No se pudo crear el acta. Inténtalo de nuevo y, si persiste, informa el código de activo al administrador.',
        severity: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const openUpload = (act: Act, mode: 'signed' | 'replace_signed' = 'signed') => {
    setUploadAct(act);
    setUploadMode(mode);
    setUploadFile(null);
    setUploadPct(0);
    setReplacementReason('');
    setUploadOpen(true);
  };

  const handleGeneratePdf = async (act: Act) => {
    if (!canWrite || isLegacyActPending(act) || act.status === 'signed' || act.status === 'void') return;
    const site = sites.find((item) => item.id === act.siteId);
    const template = templates.find((item) => item.companyId === act.companyId);
    if (!site || !template) {
      setSnackbar({ open: true, message: 'No se encontró la sede o la configuración de empresa del acta.', severity: 'warning' });
      return;
    }
    if (!(act.companyNitSnapshot || template.nit)?.trim()) {
      setSnackbar({ open: true, message: 'La empresa no tiene NIT configurado. Un administrador debe completar ese dato.', severity: 'warning' });
      return;
    }

    const printWindow = window.open('about:blank', '_blank');
    if (printWindow) printWindow.opener = null;
    try {
      setGeneratingActId(act.id);
      const { file, signatureStatus } = await generateActPdf(act.id, act.documentDetails?.discountSignatureCount ?? 1, act.documentDetails?.blankDiscountSigners === true);
      const objectUrl = URL.createObjectURL(file);
      let openedInTab = false;
      if (printWindow && !printWindow.closed) {
        printWindow.location.href = objectUrl;
        openedInTab = true;
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30 * 60 * 1000);
      } else {
        printWindow?.close();
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = file.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }

      setSnackbar({
        open: true,
        message: signatureStatus === 'not-configured'
          ? 'PDF generado sin firma de entrega: el creador no tiene una firma configurada.'
          : signatureStatus === 'creator-unverified'
            ? 'PDF generado sin firma de entrega: no se pudo verificar el creador o su nombre.'
            : signatureStatus === 'included'
              ? 'PDF generado con la firma del creador. Cuando esté firmado por el receptor, carga el PDF en el acta.'
            : openedInTab
              ? 'PDF generado y abierto para imprimir. Cuando esté firmado, carga el PDF en el acta.'
              : 'PDF generado y descargado. Cuando esté firmado, carga el PDF en el acta.',
        severity: signatureStatus === 'not-configured' || signatureStatus === 'creator-unverified' ? 'warning' : 'success',
      });
      await load();
    } catch (error) {
      printWindow?.close();
      console.error('Generate act PDF error:', error);
      setSnackbar({ open: true, message: error instanceof Error ? error.message : 'No se pudo generar el PDF.', severity: 'error' });
    } finally {
      setGeneratingActId(null);
    }
  };

  const handleUploadPdf = async () => {
    if (!canWrite) return;
    if (!uploadAct) return;
    if (!profile?.uid) {
      setSnackbar({ open: true, message: 'No se pudo identificar tu usuario para registrar la carga.', severity: 'error' });
      return;
    }
    if (!uploadFile) {
      setSnackbar({ open: true, message: 'Seleccione un archivo PDF.', severity: 'warning' });
      return;
    }
    if (uploadFile.type !== 'application/pdf' && !uploadFile.name.toLowerCase().endsWith('.pdf')) {
      setSnackbar({ open: true, message: 'El archivo debe ser un PDF.', severity: 'warning' });
      return;
    }
    if (uploadFile.size >= MAX_ACT_PDF_SIZE) {
      setSnackbar({ open: true, message: 'El PDF debe pesar menos de 10 MB.', severity: 'warning' });
      return;
    }
    if (uploadMode === 'replace_signed' && replacementReason.trim().length < 5) {
      setSnackbar({ open: true, message: 'Indique un motivo de al menos 5 caracteres para reemplazar el PDF firmado.', severity: 'warning' });
      return;
    }
    let uploadPhase: 'subir PDF a Storage' | 'registrar PDF firmado en el servidor' = 'subir PDF a Storage';
    try {
      setUploading(true);
      const ts = Date.now();
      if (isLegacyActPending(uploadAct) && uploadMode !== 'replace_signed') {
        throw new Error('El acta antigua debe ser clasificada por un administrador antes de cargar o firmar un PDF.');
      }
      if (uploadMode === 'signed' && (!['draft', 'issued'].includes(uploadAct.status) || uploadAct.signedPdf)) {
        throw new Error('El acta debe estar en borrador o emitida, sin PDF firmado previo.');
      }
      if (uploadMode === 'replace_signed' && (uploadAct.status !== 'signed' || !uploadAct.signedPdf)) {
        throw new Error('No se encontró un PDF firmado que pueda reemplazarse.');
      }
      const kind = 'signed';
      const result = await uploadFileToStorage(
        `acts/${uploadAct.id}/${kind}/${ts}-${uploadFile.name}`,
        uploadFile,
        setUploadPct,
        { uploadedByUid: profile.uid },
      );
      uploadPhase = 'registrar PDF firmado en el servidor';
      await confirmSignedActPdf(uploadAct.id, result.path, uploadMode, replacementReason.trim());

      setSnackbar({
        open: true,
        message: uploadMode === 'signed'
          ? 'PDF firmado cargado y acta cerrada.'
          : 'PDF firmado reemplazado. La versión anterior se conservó.',
        severity: 'success',
      });
      setUploadOpen(false);
      await load();
    } catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
      console.error('Upload act PDF error:', {
        phase: uploadPhase,
        code: errorCode,
        actId: uploadAct.id,
        status: uploadAct.status,
        legacyClassification: uploadAct.legacyClassification || null,
        fileSize: uploadFile.size,
        fileType: uploadFile.type || '(vacío)',
      }, error);
      const message = uploadPhase === 'subir PDF a Storage'
        ? 'Storage rechazó el PDF. Verifica que sea un archivo PDF válido, pese menos de 10 MB y que tengas acceso a la sede del acta.'
        : error instanceof Error
          ? error.message
          : 'No se pudo guardar el PDF.';
      setSnackbar({ open: true, message, severity: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleVoidAct = async () => {
    if (!voidTarget || voiding) return;
    if (voidReason.trim().length < 5) {
      setSnackbar({ open: true, message: 'Indica un motivo de al menos 5 caracteres.', severity: 'warning' });
      return;
    }
    try {
      setVoiding(true);
      await voidAct(voidTarget, voidReason, profile?.uid);
      setVoidTarget(null);
      setVoidReason('');
      await load();
      setSnackbar({ open: true, message: 'Acta anulada. Si no hay otra acta activa, el equipo vuelve a estar disponible.', severity: 'success' });
    } catch (error) {
      setSnackbar({ open: true, message: error instanceof Error ? error.message : 'No se pudo anular el acta.', severity: 'error' });
    } finally {
      setVoiding(false);
    }
  };

  const renderActStatus = (act: Act) => (
    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ minWidth: 0 }}>
      <Chip size="small" label={statusLabel[act.status]} color={statusColor(act.status) as any} sx={{ fontWeight: 700 }} />
      {acts.some((other) => !other.isDeleted && other.previousActId === act.id) && <Chip size="small" label="Histórica" variant="outlined" />}
      {act.previousActId && ['draft', 'issued'].includes(act.status) && <Chip size="small" label="Firma pendiente" color="warning" variant="outlined" />}
      {isLegacyActPending(act) && <Chip size="small" label="Revisión pendiente" color="warning" variant="outlined" sx={{ height: 'auto', maxWidth: '100%', '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 } }} />}
      {act.signatureMethod === 'electronic' && <Chip size="small" label="Firma electrónica histórica" variant="outlined" sx={{ height: 'auto', maxWidth: '100%', '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 } }} />}
      {act.status === 'void' && act.voidReason && <Typography variant="caption" sx={{ width: '100%', overflowWrap: 'anywhere' }}>
        Motivo: {act.voidReason}<br />
        {act.voidedAt?.toDate && <>Fecha: {act.voidedAt.toDate().toLocaleString('es-CO', { timeZone: 'America/Bogota' })}<br /></>}
        Usuario (ID): {act.voidedByUid || '—'}
      </Typography>}
    </Stack>
  );

  const renderActPdf = (act: Act) => (
    <Button size="small" variant="text" startIcon={<OpenInNewOutlinedIcon />} disabled={!act.pdfUrl || act.status === 'void'} onClick={() => {
      if (act.pdfUrl) window.open(act.pdfUrl, '_blank', 'noopener,noreferrer');
    }}>Abrir PDF</Button>
  );

  const beginHandover = (act: Act) => {
    setHandoverRecipient({ fullName: '', position: '', documentNumber: '', email: '', area: '', phone: '', extension: '', networkUser: '' });
    setHandoverDate('');
    setHandoverAct(act);
  };

  const saveHandover = async () => {
    if (!handoverAct || handoverBusy) return;
    try {
      setHandoverBusy(true);
      const asset = assets.find((item) => item.id === handoverAct.assetId);
      const site = sites.find((item) => item.id === handoverAct.siteId);
      if (!asset || !site) throw new Error('No se encontraron los datos del equipo o la sede. Actualiza la lista.');
      await changeActResponsibility(handoverAct.id, handoverRecipient, asset.updatedAt ?? null, site.updatedAt ?? null, handoverDate);
      setHandoverAct(null);
      await load();
      setSnackbar({ open: true, severity: 'success', message: 'Responsable actualizado y nueva acta creada en borrador. Revisa accesorios y condiciones antes de imprimir.' });
    } catch (error) {
      setSnackbar({ open: true, severity: 'error', message: error instanceof Error ? error.message : 'No se pudo cambiar el responsable.' });
    } finally { setHandoverBusy(false); }
  };

  const renderActActions = (act: Act, mobile = false) => {
    const canEdit = canWrite && ['draft', 'issued'].includes(act.status) && !isLegacyActPending(act);
    const canVoid = canEdit && !act.signedPdf && !act.signatureMethod
      && (profile?.accessScope !== 'sites' || Boolean(profile.siteIds?.includes(act.siteId)));
    const isSuperseded = acts.some((other) => !other.isDeleted && other.status !== 'void' && other.previousActId === act.id);
    const isHistorical = acts.some((other) => !other.isDeleted && other.previousActId === act.id);
    const canHandover = canWrite && act.status === 'signed' && !isSuperseded
      && (act.documentDetails?.discountSignatureCount ?? 1) === 1
      && (profile?.accessScope !== 'sites' || Boolean(profile.siteIds?.includes(act.siteId)));
    const openVoid = () => { setVoidReason(''); setVoidTarget(act); };
    if (mobile) {
      return (
        <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap">
          {canEdit && <Button size="small" startIcon={<EditOutlinedIcon />} aria-label={act.status === 'issued' ? 'Corregir acta' : 'Editar borrador'} onClick={() => openEdit(act)}>{act.status === 'issued' ? 'Corregir' : 'Editar'}</Button>}
          {canEdit && <Button size="small" startIcon={<DescriptionOutlinedIcon />} aria-label="Imprimir acta" onClick={() => handleGeneratePdf(act)} disabled={generatingActId === act.id}>{generatingActId === act.id ? 'Preparando…' : 'Imprimir'}</Button>}
          {canEdit && <Button size="small" startIcon={<UploadFileOutlinedIcon />} aria-label="Cargar PDF firmado" onClick={() => openUpload(act, 'signed')}>Cargar firmado</Button>}
          {canVoid && <Button size="small" color="error" startIcon={<BlockOutlinedIcon />} onClick={openVoid}>Anular</Button>}
          {canHandover && <Button size="small" startIcon={<PersonAddAltOutlinedIcon />} onClick={() => beginHandover(act)}>Cambiar responsable</Button>}
          {act.status === 'signed' && act.signedPdf && canWrite && !isHistorical && <Button size="small" startIcon={<UploadFileOutlinedIcon />} aria-label="Reemplazar PDF" onClick={() => openUpload(act, 'replace_signed')}>Reemplazar PDF</Button>}
        </Stack>
      );
    }
    return (
      <Stack direction="row" spacing={0.5} justifyContent="flex-end" flexWrap="nowrap">
        {canEdit && <Tooltip title={act.status === 'issued' ? 'Corregir acta' : 'Editar borrador'}><IconButton size="small" aria-label={act.status === 'issued' ? 'Corregir acta' : 'Editar borrador'} onClick={() => openEdit(act)}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
        {canEdit && <Tooltip title={generatingActId === act.id ? 'Preparando…' : 'Imprimir acta'}><span><IconButton size="small" aria-label="Imprimir acta" onClick={() => handleGeneratePdf(act)} disabled={generatingActId === act.id}><DescriptionOutlinedIcon fontSize="small" /></IconButton></span></Tooltip>}
        {canEdit && <Tooltip title="Cargar PDF firmado"><IconButton size="small" aria-label="Cargar PDF firmado" onClick={() => openUpload(act, 'signed')}><UploadFileOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
        {canVoid && <Tooltip title="Anular acta"><IconButton size="small" color="error" aria-label="Anular acta" onClick={openVoid}><BlockOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
        {canHandover && <Tooltip title="Cambiar responsable"><IconButton size="small" aria-label="Cambiar responsable" onClick={() => beginHandover(act)}><PersonAddAltOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
        {act.status === 'signed' && act.signedPdf && canWrite && !isHistorical && <Tooltip title="Reemplazar PDF"><IconButton size="small" aria-label="Reemplazar PDF" onClick={() => openUpload(act, 'replace_signed')}><UploadFileOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
      </Stack>
    );
  };

  return (
    <Stack spacing={2.25} sx={{ '& > .MuiCard-root': { borderRadius: '16px' }, '& > .MuiStack-root .MuiButton-root, & > .MuiCard-root .MuiButton-root': { borderRadius: '10px' } }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" alignItems={{ sm: 'flex-end' }} sx={{ pt: { xs: 0.5, md: 1 }, pb: 0.5 }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.8 }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'secondary.main' }} />
            <Typography variant="inherit" sx={{ fontSize: '0.69rem', color: 'text.secondary', fontWeight: 750, letterSpacing: '0.12em', textTransform: 'uppercase' }}>Gestión de activos TI</Typography>
          </Stack>
          <Typography component="h1" variant="inherit" sx={{ fontWeight: 750, fontSize: { xs: '1.6rem', md: '1.95rem' }, letterSpacing: '-0.035em', lineHeight: 1.15 }}>
            Actas
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Crea, gestiona y adjunta actas de entrega por activo.
          </Typography>
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} useFlexGap flexWrap="wrap" justifyContent={{ sm: 'flex-end' }}>
          {role === 'admin' && <Button component={RouterLink} to="/act-legacy" variant="outlined" startIcon={<FactCheckOutlinedIcon />}>Revisar actas antiguas</Button>}
          {role === 'admin' && <Button component={RouterLink} to="/act-templates" variant="outlined" startIcon={<SettingsOutlinedIcon />}>Configurar empresas</Button>}
          {canWrite && <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate} disabled={loading || checkingAvailability || !assetTypesReady}>{checkingAvailability ? 'Verificando…' : 'Nueva acta'}</Button>}
        </Stack>
      </Stack>

      {!canWrite && (
        <Alert severity="info">Modo solo lectura (Gerencia/Auditoría). Puedes ver y descargar actas, pero no crear o modificar.</Alert>
      )}
      {assetTypesError && <Alert severity="error">No se pudo consultar el catálogo de tipos de equipo. Revisa la conexión antes de crear un acta.</Alert>}

      <Card>
        <CardContent>
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 38, height: 38, borderRadius: '10px', color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.09) }}><TuneOutlinedIcon fontSize="small" /></Box>
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 750 }}>Filtros de consulta</Typography>
              <Typography variant="caption" color="text.secondary">Encuentra actas por activo, colaborador, estado o sede</Typography>
            </Box>
          </Stack>
          <Grid container spacing={2} alignItems="center">
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                label="Buscar"
                size="small"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Código del activo o nombre del colaborador..."
                fullWidth
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchOutlinedIcon />
                    </InputAdornment>
                  ),
                }}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <FormControl fullWidth size="small">
                <InputLabel id="act-status-label">Estado</InputLabel>
                <Select
                  labelId="act-status-label"
                  label="Estado"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus((e.target.value as any) || '')}
                >
                  <MenuItem value="">Todos</MenuItem>
                  <MenuItem value="draft">Borrador</MenuItem>
                  <MenuItem value="issued">Emitida</MenuItem>
                  <MenuItem value="signed">Firmada</MenuItem>
                  <MenuItem value="void">Anulada</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <FormControl fullWidth size="small">
                <InputLabel id="act-site-label">Sede</InputLabel>
                <Select labelId="act-site-label" label="Sede" value={filterSiteId} onChange={(e) => setFilterSiteId(String(e.target.value))}>
                  <MenuItem value="">Todas</MenuItem>
                  {sites
                    .slice()
                    .sort(compareSiteNames)
                    .map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name} ({s.prefix})
                      </MenuItem>
                    ))}
                </Select>
              </FormControl>
            </Grid>
          </Grid>
          {(filterText || filterStatus || filterSiteId) && (
            <Box sx={{ mt: 1.25, display: 'flex', justifyContent: 'flex-end' }}><Button size="small" onClick={() => { setFilterText(''); setFilterStatus(''); setFilterSiteId(''); }}>Restablecer filtros</Button></Box>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: 0 }}>
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ px: 2.5, py: 2 }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 38, height: 38, borderRadius: '10px', color: 'secondary.main', bgcolor: alpha(theme.palette.secondary.main, 0.1) }}><AssignmentOutlinedIcon fontSize="small" /></Box>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 750, letterSpacing: '-0.015em' }}>Registro de actas</Typography>
              <Typography variant="caption" color="text.secondary">{loading ? 'Consultando actas…' : `${filteredActs.length.toLocaleString('es-CO')} ${filteredActs.length === 1 ? 'acta coincide' : 'actas coinciden'} con los filtros actuales`}</Typography>
            </Box>
          </Stack>
          {loading ? (
            <Box sx={{ p: 3 }}>
              <Typography variant="body2" color="text.secondary">
                Cargando actas…
              </Typography>
            </Box>
          ) : (
            <>
            <Box sx={{ display: { xs: 'none', lg: 'block' }, overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 850, tableLayout: 'fixed', '& .MuiTableCell-root': { px: 1.25, py: 1.25 }, '& .MuiTableCell-head': { fontWeight: 700, fontSize: '0.75rem', whiteSpace: 'nowrap' } }}>
              <colgroup><col style={{ width: '24%' }} /><col style={{ width: '22%' }} /><col style={{ width: '20%' }} /><col style={{ width: '16%' }} /><col style={{ width: 160 }} /></colgroup>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 900 }}>Activo</TableCell>
                  <TableCell sx={{ fontWeight: 900 }}>Colaborador</TableCell>
                  <TableCell sx={{ fontWeight: 900 }}>Sede / Empresa</TableCell>
                  <TableCell sx={{ fontWeight: 900 }}>Estado / PDF</TableCell>
                  <TableCell sx={{ fontWeight: 900 }} align="right">
                    Acciones
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredActs.map((act) => {
                  const site = sites.find((s) => s.id === act.siteId);
                  return (
                    <TableRow key={act.id} hover>
                      <TableCell>
                        <Typography variant="subtitle2" sx={{ fontWeight: 750, color: 'primary.main', overflowWrap: 'anywhere' }}>
                          {act.fixedAssetIdSnapshot || '—'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                          {act.assetSnapshot?.brand} {act.assetSnapshot?.model} · S/N: {act.assetSnapshot?.serial}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                          {act.recipient?.fullName || '—'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                          {act.recipient?.position || '—'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{site?.name || '—'}</Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{companyLabel(act.companyId)}</Typography>
                      </TableCell>
                      <TableCell>
                        {renderActStatus(act)}
                        {renderActPdf(act)}
                      </TableCell>
                      <TableCell align="right">{renderActActions(act)}</TableCell>
                    </TableRow>
                  );
                })}

                {filteredActs.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} sx={{ py: 6 }}>
                      <Typography variant="body2" color="text.secondary" align="center">
                        No hay actas.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            </Box>
            <Box sx={{ display: { xs: 'block', lg: 'none' }, px: 2 }}>
              {filteredActs.map((act) => {
                const site = sites.find((item) => item.id === act.siteId);
                return (
                  <Box component="article" key={act.id} sx={{ py: 2, borderTop: '1px solid', borderColor: 'divider' }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle2" color="primary.main" sx={{ fontWeight: 750, overflowWrap: 'anywhere' }}>{act.fixedAssetIdSnapshot || '—'}</Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{act.assetSnapshot?.brand} {act.assetSnapshot?.model} · S/N: {act.assetSnapshot?.serial}</Typography>
                      </Box>
                      {renderActStatus(act)}
                    </Stack>
                    <Typography variant="body2" sx={{ fontWeight: 700, mt: 1.25, overflowWrap: 'anywhere' }}>{act.recipient?.fullName || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>{act.recipient?.position || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, overflowWrap: 'anywhere' }}>{site?.name || '—'} · {companyLabel(act.companyId)}</Typography>
                    <Stack alignItems="flex-start" spacing={0.5} sx={{ mt: 0.75 }}>
                      {renderActPdf(act)}
                      {renderActActions(act, true)}
                    </Stack>
                  </Box>
                );
              })}
              {filteredActs.length === 0 && <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 6 }}>No hay actas.</Typography>}
            </Box>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(handoverAct)} onClose={() => !handoverBusy && setHandoverAct(null)} fullWidth maxWidth="sm">
        <DialogTitle>Cambiar responsable · {handoverAct?.fixedAssetIdSnapshot}</DialogTitle>
        <DialogContent>
          <Alert severity="info" sx={{ mb: 2 }}>El acta firmada anterior se conserva. Se registrará el cambio y se creará un borrador con datos actuales del equipo y accesorios del acta anterior; revísalos antes de imprimir.</Alert>
          {handoverAct && <Box sx={{ mb: 2 }}>
            <Typography variant="body2"><strong>Equipo actual:</strong> {assets.find((asset) => asset.id === handoverAct.assetId)?.brand || '—'} {assets.find((asset) => asset.id === handoverAct.assetId)?.model || ''} · Serial: {assets.find((asset) => asset.id === handoverAct.assetId)?.serial || '—'}</Typography>
            <Typography variant="body2"><strong>Accesorios del acta anterior:</strong> cargador {handoverAct.documentDetails?.charger || '—'}, mouse {handoverAct.documentDetails?.mouse || '—'}, monitor {handoverAct.documentDetails?.monitor || '—'}, teclado {handoverAct.documentDetails?.keyboard || '—'}.</Typography>
            <Typography variant="caption" color="text.secondary">Después de crear el borrador puedes corregir accesorios, software y condiciones antes de generar el PDF.</Typography>
          </Box>}
          <Stack spacing={2} sx={{ pt: 1 }}>
            {([['fullName', 'Nombre completo'], ['position', 'Cargo'], ['documentNumber', 'Documento de identidad'], ['email', 'Correo'], ['area', 'Área'], ['phone', 'Teléfono'], ['extension', 'Extensión'], ['networkUser', 'Usuario de red']] as const).map(([key, label]) =>
              <TextField key={key} label={label} value={handoverRecipient[key]} required={['fullName', 'position', 'documentNumber'].includes(key)}
                onChange={(event) => setHandoverRecipient((value) => ({ ...value, [key]: event.target.value }))} disabled={handoverBusy} fullWidth />)}
            <TextField label="Fecha real de entrega (opcional)" type="date" InputLabelProps={{ shrink: true }} value={handoverDate}
              onChange={(event) => setHandoverDate(event.target.value)} disabled={handoverBusy} helperText="Déjala vacía si se desconoce; se registra por separado la fecha del cambio." />
          </Stack>
        </DialogContent>
        <DialogActions><Button disabled={handoverBusy} onClick={() => setHandoverAct(null)}>Cancelar</Button>
          <Button variant="contained" disabled={handoverBusy || !handoverRecipient.fullName.trim() || !handoverRecipient.position.trim() || !handoverRecipient.documentNumber.trim()}
            onClick={() => void saveHandover()}>{handoverBusy ? 'Guardando…' : 'Cambiar y crear borrador'}</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(voidTarget)} onClose={() => !voiding && setVoidTarget(null)} fullWidth maxWidth="sm">
        <DialogTitle>Anular acta {voidTarget?.fixedAssetIdSnapshot}</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>El acta quedará anulada y no podrá editarse ni imprimirse como vigente. Descarta las copias descargadas o impresas; no podemos retirarlas automáticamente.</Alert>
          <TextField autoFocus fullWidth multiline minRows={2} label="Motivo de la anulación" value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)} disabled={voiding} required
            inputProps={{ maxLength: 500 }} helperText="Obligatorio: entre 5 y 500 caracteres." />
        </DialogContent>
        <DialogActions><Button onClick={() => setVoidTarget(null)} disabled={voiding}>Cancelar</Button>
          <Button color="error" variant="contained" onClick={() => void handleVoidAct()} disabled={voiding || voidReason.trim().length < 5}>{voiding ? 'Anulando…' : 'Confirmar anulación'}</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={createOpen}
        onClose={() => !creating && !checkingSerial && setCreateOpen(false)}
        fullWidth
        maxWidth="md"
        PaperProps={{ sx: { borderRadius: { xs: '12px', sm: '18px' }, maxHeight: { xs: 'calc(100% - 24px)', sm: '92vh' }, m: { xs: 1.5, sm: 4 } } }}
      >
        <DialogTitle component="div" sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 2.5 }, pb: 1 }}>
          <Typography component="h2" variant="h6" sx={{ fontWeight: 900 }}>{editingAct ? (editingAct.status === 'issued' ? 'Corregir acta emitida' : 'Editar borrador') : 'Nueva acta'}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Datos del equipo, colaborador y autorización de entrega.</Typography>
        </DialogTitle>
        <DialogContent sx={{ px: { xs: 2, sm: 3 }, bgcolor: 'action.hover' }}>
          <Box component="form" onSubmit={handleSaveCreate} sx={{ mt: 1 }}>
            <Box sx={{ p: { xs: 2, sm: 2.25 }, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper' }}>
            <Stack spacing={2}>
              {editingAct && (
                <>
                  <Alert severity={editingAct.status === 'issued' ? 'warning' : 'info'}>
                    {editingAct.status === 'issued'
                      ? 'Al guardar, el acta regresará a Borrador y tendrás que imprimirla otra vez. La copia impresa anterior queda obsoleta: descártala y no la firmes.'
                      : 'Los cambios se guardarán sobre esta misma acta. El activo, la sede y la empresa se mantienen sin cambios.'}
                  </Alert>
                  <TextField
                    label={editingAct.status === 'issued' ? 'Motivo de la corrección' : 'Nota de edición (opcional)'}
                    value={editReason}
                    onChange={(event) => setEditReason(event.target.value)}
                    helperText={editingAct.status === 'issued' ? 'Obligatorio; mínimo 5 caracteres.' : 'Quedará registrado junto con la versión anterior.'}
                    required={editingAct.status === 'issued'}
                    inputProps={{ maxLength: 500 }}
                    fullWidth
                    multiline
                    minRows={2}
                    disabled={!canWrite || creating}
                  />
                </>
              )}
              <FormControl fullWidth required disabled={!canWrite || creating || Boolean(editingAct)}>
                <InputLabel id="act-create-company-label">Empresa</InputLabel>
                <Select
                  labelId="act-create-company-label"
                  label="Empresa"
                  value={createCompanyId}
                  onChange={(e) => {
                    setCreateCompanyId(String(e.target.value));
                    setCreateSiteId('');
                    setAssetId('');
                    setRecipientName('');
                    setRecipientPosition('');
                    setRecipientEmail('');
                    setRecipientDocument('');
                    setRecipientArea('');
                    setRecipientPhone('');
                    setRecipientExtension('');
                    setRecipientNetworkUser('');
                    setObservations('');
                    setDocumentDetails(createEmptyDocumentDetails());
                  }}
                >
                  <MenuItem value="">Seleccione una empresa...</MenuItem>
                  {availableCompanies.map((company) => <MenuItem key={company.id} value={company.id}>{company.label}</MenuItem>)}
                </Select>
              </FormControl>

              {!editingAct && createCompanyId && (
                <Alert severity={selectedTemplate?.nit ? 'info' : 'warning'}>
                  {selectedTemplate?.nit
                    ? `El formato y logo de ${companyLabel(createCompanyId)} se aplicarán automáticamente. NIT: ${selectedTemplate.nit}.`
                    : `Falta configurar el NIT de ${companyLabel(createCompanyId)}. Solicita al administrador completarlo antes de guardar el acta.`}
                </Alert>
              )}

              <FormControl fullWidth required disabled={!canWrite || creating || Boolean(editingAct)}>
                <InputLabel id="act-create-site-label">Sede</InputLabel>
                <Select
                  labelId="act-create-site-label"
                  label="Sede"
                  value={createSiteId}
                  disabled={!canWrite || creating || !createCompanyId || Boolean(editingAct)}
                  onChange={(e) => {
                    const siteId = String(e.target.value);
                    const director = sites.find((site) => site.id === siteId)?.director;
                    setCreateSiteId(siteId);
                    setAssetId('');
                    setDirector({ ...director });
                    setRecipientName('');
                    setRecipientPosition('');
                    setRecipientEmail('');
                    setRecipientDocument('');
                    setRecipientArea('');
                    setRecipientPhone('');
                    setRecipientExtension('');
                    setRecipientNetworkUser('');
                    setObservations('');
                    setDocumentDetails(createEmptyDocumentDetails());
                  }}
                >
                  <MenuItem value="">{createCompanyId ? 'Seleccione una sede...' : 'Seleccione primero una empresa'}</MenuItem>
                  {sitesForCreateCompany.map((site) => {
                      const siteAssetCount = assets.filter((asset) => asset.siteId === site.id && assetAvailableForAct(asset, occupiedAssetIds)).length;
                      return (
                        <MenuItem key={site.id} value={site.id}>
                          {site.name} · {siteAssetCount} activo{siteAssetCount === 1 ? '' : 's'} disponible{siteAssetCount === 1 ? '' : 's'}
                        </MenuItem>
                      );
                    })}
                </Select>
              </FormControl>

              <FormControl fullWidth required disabled={!canWrite || creating || !createSiteId || Boolean(editingAct)}>
                <InputLabel id="act-asset-label">Activo</InputLabel>
                <Select
                  labelId="act-asset-label"
                  label="Activo"
                  value={assetId}
                  onChange={(e) => {
                    const id = String(e.target.value);
                    setAssetId(id);
                    const asset = assets.find((a) => a.id === id);
                    const amount = actAssetAmount(asset?.cost);
                    setDocumentDetails((current) => ({
                      ...current,
                      license: actAssetLicense(asset?.os),
                      discountAmountWords: amount?.discountAmountWords || '',
                      discountAmountValue: amount?.discountAmountValue || '',
                    }));
                    if (asset) {
                      setDocumentDetails((current) => ({
                        ...current,
                        ...actDeviceType(asset.type, assetTypes),
                      }));
                    }
                  }}
                >
                  <MenuItem value="">
                    {!createSiteId
                      ? 'Seleccione primero una sede'
                      : assetsForCreateSite.length === 0
                        ? 'No hay activos disponibles para una nueva acta'
                        : 'Seleccione un activo...'}
                  </MenuItem>
                  {assetsForCreateSite.map((a) => (
                      <MenuItem key={a.id} value={a.id}>
                        {a.fixedAssetId} · {a.brand} {a.model} · S/N: {a.serial} · Estado: {a.status}
                      </MenuItem>
                    ))}
                </Select>
              </FormControl>

              {editingAct ? (
                <Alert severity="info">
                  Activo fijo: {editingAct.fixedAssetIdSnapshot} · Sede: {sites.find((site) => site.id === editingAct.siteId)?.name || editingAct.siteId} · Empresa: {companyLabel(editingAct.companyId)}. Esta relación no se modifica al corregir el acta.
                </Alert>
              ) : selectedAsset && (
                <Alert severity="success">
                  Empresa: {companyLabel(createCompanyId)} · Sede: {selectedSite?.name} · Activo: {selectedAsset.fixedAssetId}. Los datos del equipo se copiarán automáticamente.
                </Alert>
              )}

              {editingAct && <Alert severity="info">
                <Typography variant="body2">Serial guardado en el acta: <strong>{editingAct.assetSnapshot?.serial || 'Sin serial'}</strong></Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button size="small" variant="outlined" onClick={() => void compareSerial()} disabled={!canWrite || creating || checkingSerial}>
                    {checkingSerial ? 'Procesando...' : 'Actualizar serial desde Inventario'}
                  </Button>
                </Stack>
              </Alert>}

              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Director de unidad</Typography>
              {editingAct && !editingAct.documentDetails?.directorSnapshot && (
                <Alert severity="warning">Esta acta anterior no identifica al director por separado. Confirma sus datos; no se asignarán automáticamente. Al guardar la corrección, la autorización tendrá espacios en blanco para diligenciar las firmas.</Alert>
              )}
              {!editingAct && createSiteId && (
                <Alert severity={selectedSite?.director?.fullName ? 'info' : 'warning'}>
                  {selectedSite?.director?.fullName
                    ? 'Datos del director cargados desde la sede. Puedes ajustarlos para esta acta sin modificar la sede.'
                    : 'Esta sede no tiene director registrado. Completa los datos para esta acta o configúralos en Sedes.'}
                </Alert>
              )}
              <TextField label="Nombre del director" value={director.fullName || ''} onChange={(e) => setDirector((current) => ({ ...current, fullName: e.target.value }))} required fullWidth disabled={!canWrite || creating} />
              {sharedEquipment && <>
                <Alert severity="info">Al haber varios responsables, los datos del director aparecerán también en Datos del colaborador. Las firmas del descuento quedarán en blanco.</Alert>
                <TextField label="Cargo del director" value={director.position || ''} onChange={(e) => setDirector((current) => ({ ...current, position: e.target.value }))} required fullWidth disabled={!canWrite || creating} />
                <TextField label="Documento del director" value={director.documentNumber || ''} onChange={(e) => setDirector((current) => ({ ...current, documentNumber: e.target.value }))} required fullWidth disabled={!canWrite || creating} />
                <TextField label="Correo del director (opcional)" value={director.email || ''} onChange={(e) => setDirector((current) => ({ ...current, email: e.target.value }))} fullWidth disabled={!canWrite || creating} />
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}><TextField label="Área (opcional)" value={director.area || ''} onChange={(e) => setDirector((current) => ({ ...current, area: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                  <Grid size={{ xs: 8, sm: 4 }}><TextField label="Teléfono (opcional)" value={director.phone || ''} onChange={(e) => setDirector((current) => ({ ...current, phone: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                  <Grid size={{ xs: 4, sm: 2 }}><TextField label="Ext." value={director.extension || ''} onChange={(e) => setDirector((current) => ({ ...current, extension: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                </Grid>
                <TextField label="Usuario de red (opcional)" value={director.networkUser || ''} onChange={(e) => setDirector((current) => ({ ...current, networkUser: e.target.value }))} fullWidth disabled={!canWrite || creating} />
              </>}
              {!sharedEquipment && <>
              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Datos del colaborador responsable</Typography>
              {editingAct && !editingAct.documentDetails?.directorSnapshot && <Alert severity="warning">Verifica que estos datos correspondan al colaborador responsable; el acta anterior usaba una sola persona para ambas secciones.</Alert>}
              <TextField
                label="Nombre completo"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                required
                fullWidth
                disabled={!canWrite || creating}
              />
              <TextField
                label="Cargo"
                value={recipientPosition}
                onChange={(e) => setRecipientPosition(e.target.value)}
                required
                fullWidth
                disabled={!canWrite || creating}
              />
              <TextField
                label="Documento de identidad"
                value={recipientDocument}
                onChange={(e) => setRecipientDocument(e.target.value)}
                required
                fullWidth
                disabled={!canWrite || creating}
              />
              <TextField
                label="Correo (opcional)"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                fullWidth
                disabled={!canWrite || creating}
              />
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField label="Área (opcional)" value={recipientArea} onChange={(e) => setRecipientArea(e.target.value)} fullWidth disabled={!canWrite || creating} />
                </Grid>
                <Grid size={{ xs: 8, sm: 4 }}>
                  <TextField label="Teléfono (opcional)" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} fullWidth disabled={!canWrite || creating} />
                </Grid>
                <Grid size={{ xs: 4, sm: 2 }}>
                  <TextField label="Ext." value={recipientExtension} onChange={(e) => setRecipientExtension(e.target.value)} fullWidth disabled={!canWrite || creating} />
                </Grid>
              </Grid>
              <TextField label="Usuario de red (opcional)" value={recipientNetworkUser} onChange={(e) => setRecipientNetworkUser(e.target.value)} fullWidth disabled={!canWrite || creating} />
              </>}
              <Divider />
              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Hardware y accesorios</Typography>
              <Typography variant="body2" color="text.secondary">El tipo se precarga según el activo; puedes ajustar las opciones para que coincidan con lo que se entrega.</Typography>
              <FormGroup row>
                {deviceTypeOptions.map(({ key, label }) => (
                  <FormControlLabel
                    key={key}
                    label={label}
                    control={<Checkbox
                      checked={documentDetails.deviceTypes[key]}
                      onChange={(event) => setDocumentDetails((current) => ({
                        ...current,
                        deviceTypes: { ...current.deviceTypes, [key]: event.target.checked },
                      }))}
                      disabled={!canWrite || creating}
                    />}
                  />
                ))}
              </FormGroup>
              {documentDetails.deviceTypes.other && (
                <TextField
                  label="Tipo de equipo (opcional)"
                  value={documentDetails.otherDeviceType || ''}
                  onChange={(e) => setDocumentDetails((current) => ({ ...current, otherDeviceType: e.target.value }))}
                  fullWidth
                  disabled={!canWrite || creating}
                />
              )}
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Cargador" value={documentDetails.charger || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, charger: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Mouse" value={documentDetails.mouse || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, mouse: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Monitor" value={documentDetails.monitor || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, monitor: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Licencia" value={documentDetails.license || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, license: e.target.value }))} helperText="En actas nuevas se completa con el sistema operativo; puedes editarlo." fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Teclado" value={documentDetails.keyboard || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, keyboard: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="Teléfono serial" value={documentDetails.phoneSerial || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, phoneSerial: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}><TextField label="IMEI teléfono" value={documentDetails.phoneImei || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, phoneImei: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
              </Grid>
              <Divider />
              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Software entregado o solicitado</Typography>
              <Typography variant="subtitle2">Software estándar corporativo</Typography>
              <FormGroup row>
                {standardSoftwareOptions.map(({ key, label }) => (
                  <FormControlLabel key={key} label={label} control={<Checkbox checked={documentDetails.standardSoftware[key]} onChange={(event) => setDocumentDetails((current) => ({ ...current, standardSoftware: { ...current.standardSoftware, [key]: event.target.checked } }))} disabled={!canWrite || creating} />} />
                ))}
              </FormGroup>
              <Typography variant="subtitle2">Software especial solicitado</Typography>
              <FormGroup row>
                {requestedSoftwareOptions.map(({ key, label }) => (
                  <FormControlLabel key={key} label={label} control={<Checkbox checked={documentDetails.requestedSoftware[key]} onChange={(event) => setDocumentDetails((current) => ({ ...current, requestedSoftware: { ...current.requestedSoftware, [key]: event.target.checked } }))} disabled={!canWrite || creating} />} />
                ))}
              </FormGroup>
              <TextField
                label="Otro software (uno por línea, máximo 6)"
                value={documentDetails.otherSoftware || ''}
                onChange={(e) => setDocumentDetails((current) => ({ ...current, otherSoftware: e.target.value }))}
                fullWidth
                multiline
                minRows={2}
                helperText="Estos nombres también se imprimirán en el formato."
                disabled={!canWrite || creating}
              />
              <Divider />
              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Autorización del formato</Typography>
              {!editingAct && selectedAsset && !actAssetAmount(selectedAsset.cost) && (
                <Alert severity="warning">
                  No se pudo autocompletar el costo del activo. Revisa en Inventario que sea mayor que cero y tenga hasta dos decimales, o escribe los valores manualmente.
                </Alert>
              )}
              <FormControl fullWidth disabled={!canWrite || creating}>
                <InputLabel id="act-party-type-label">Tipo de vinculación</InputLabel>
                <Select
                  labelId="act-party-type-label"
                  label="Tipo de vinculación"
                  value={documentDetails.partyType || 'employee'}
                  onChange={(e) => setDocumentDetails((current) => ({ ...current, partyType: e.target.value as 'employee' | 'contractor' }))}
                >
                  <MenuItem value="employee">Trabajador</MenuItem>
                  <MenuItem value="contractor">Contratista</MenuItem>
                </Select>
              </FormControl>
              <FormGroup row>
                <FormControlLabel label="Descuento de honorarios" control={<Checkbox checked={documentDetails.discountSources.fees} onChange={(event) => setDocumentDetails((current) => ({ ...current, discountSources: { ...current.discountSources, fees: event.target.checked } }))} disabled={!canWrite || creating} />} />
                <FormControlLabel label="Descuento de salarios" control={<Checkbox checked={documentDetails.discountSources.salary} onChange={(event) => setDocumentDetails((current) => ({ ...current, discountSources: { ...current.discountSources, salary: event.target.checked } }))} disabled={!canWrite || creating} />} />
                <FormControlLabel label="Descuento de prestaciones sociales" control={<Checkbox checked={documentDetails.discountSources.benefits} onChange={(event) => setDocumentDetails((current) => ({ ...current, discountSources: { ...current.discountSources, benefits: event.target.checked } }))} disabled={!canWrite || creating} />} />
              </FormGroup>
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, sm: 7 }}><TextField label="Valor en letras (opcional)" value={documentDetails.discountAmountWords || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, discountAmountWords: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
                <Grid size={{ xs: 12, sm: 5 }}><TextField label="Valor numérico (opcional)" value={documentDetails.discountAmountValue || ''} onChange={(e) => setDocumentDetails((current) => ({ ...current, discountAmountValue: e.target.value }))} fullWidth disabled={!canWrite || creating} /></Grid>
              </Grid>
              <Typography variant="caption" color="text.secondary">
                Los valores se completan con el costo del activo al seleccionarlo y pueden editarse. Si cambias uno, verifica que ambos coincidan.
              </Typography>
              <FormControl fullWidth disabled={!canWrite || creating}>
                <InputLabel id="act-discount-signatures-label">Firmas para la autorización</InputLabel>
                <Select
                  labelId="act-discount-signatures-label"
                  label="Firmas para la autorización"
                  value={documentDetails.discountSignatureCount ?? 1}
                  onChange={(event) => {
                    const count = Number(event.target.value);
                    if (!sharedEquipment && count > 1 && (recipientName.trim() || recipientPosition.trim() || recipientDocument.trim())
                      && !window.confirm('Para equipos compartidos se mostrarán los datos del director. Los datos del colaborador no se guardarán si mantienes esta opción. ¿Continuar?')) return;
                    if (sharedEquipment && count === 1
                      && !window.confirm('Para un solo responsable debes verificar los datos del colaborador que usa el equipo. ¿Continuar?')) return;
                    setDocumentDetails((current) => {
                    const { discountSignatureCount: _previousCount, ...remaining } = current;
                    return count === 1 ? remaining : { ...remaining, discountSignatureCount: count };
                    });
                  }}
                >
                  <MenuItem value={1}>Un espacio en blanco</MenuItem>
                  {[2, 3, 4, 5].map((count) => <MenuItem key={count} value={count}>{count} espacios en blanco</MenuItem>)}
                </Select>
              </FormControl>
              <Typography variant="body2" color="text.secondary">
                En la autorización se imprimirán espacios en blanco para nombre, identificación, cargo y firma.
              </Typography>
              <Divider />
              <Typography variant="subtitle1" sx={{ fontWeight: 900 }}>Observaciones</Typography>
              <TextField
                label="Observaciones (opcional)"
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                fullWidth
                multiline
                minRows={3}
                disabled={!canWrite || creating}
              />
            </Stack>
            </Box>

            <DialogActions sx={{ position: 'sticky', bottom: 0, zIndex: 1, mt: 2, px: 1.5, py: 1, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '12px', boxShadow: 2 }}>
              <Button onClick={() => setCreateOpen(false)} disabled={creating || checkingSerial}>Cancelar</Button>
              <Button type="submit" variant="contained" disabled={!canWrite || creating || checkingSerial}>
                {editingAct ? 'Guardar cambios' : 'Guardar borrador'}
              </Button>
            </DialogActions>
          </Box>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onClose={() => !uploading && setUploadOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>
          {uploadMode === 'signed' ? 'Cargar acta firmada' : 'Reemplazar PDF del acta'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity="info">
              {uploadMode === 'signed'
                ? 'Adjunta el PDF con las firmas manuales. Al guardarlo, el acta quedará cerrada; si el archivo es incorrecto, podrás reemplazarlo y el anterior se conservará en el historial.'
                : 'El PDF actual no se eliminará: quedará registrado en el historial junto con el motivo del reemplazo.'}
            </Alert>
            {uploadAct?.pdfUrl && (
              <Typography variant="body2" color="text.secondary">
                Archivo actual: <strong>{uploadAct.pdfName || 'PDF del acta'}</strong>
              </Typography>
            )}
            {uploadMode === 'replace_signed' && (
              <TextField
                label="Motivo del reemplazo"
                value={replacementReason}
                onChange={(event) => setReplacementReason(event.target.value)}
                helperText="Registre por qué se reemplaza el PDF firmado."
                required
                fullWidth
                multiline
                minRows={2}
                disabled={uploading}
              />
            )}
            {uploading && (
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Subiendo… {uploadPct}%
                </Typography>
                <LinearProgress variant="determinate" value={uploadPct} sx={{ mt: 0.5, borderRadius: 99 }} />
              </Box>
            )}
            <Button component="label" variant="outlined" startIcon={<UploadFileOutlinedIcon />} disabled={!canWrite || uploading}>
              {uploadFile ? `Archivo: ${uploadFile.name}` : 'Seleccionar PDF'}
              <input
                hidden
                type="file"
                accept="application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setUploadFile(file);
                  setUploadPct(0);
                  e.target.value = '';
                }}
              />
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setUploadOpen(false)} disabled={uploading}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={handleUploadPdf} disabled={!canWrite || uploading}>
            {uploadMode === 'signed' ? 'Guardar PDF firmado' : 'Reemplazar PDF'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={5000}
        onClose={() => setSnackbar({ open: false, message: '', severity: 'success' })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={snackbar.severity} onClose={() => setSnackbar({ open: false, message: '', severity: 'success' })}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Stack>
  );
};

export default Acts;
