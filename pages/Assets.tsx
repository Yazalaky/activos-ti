import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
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
  TablePagination,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import KeyboardReturnOutlinedIcon from '@mui/icons-material/KeyboardReturnOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { addAsset, bulkDecommissionAssetsForSite, decommissionAsset, getAssets, getSites, getActs, moveAssetToSite, updateAsset, updateAssetAssignment, getMaintenances, getResponsibilityVerifications, confirmResponsibility } from '../services/api';
import { previewSiteInventoryReset, resetSiteInventory, type PreviewSiteInventoryResetOutput } from '../services/adminApi';
import type { Act, Asset, AssetType, Assignment, Site, Status, Maintenance, ResponsibilityVerification } from '../types';
import { uploadFileToStorage } from '../services/storageUpload';
import { useAuth } from '../auth/AuthContext';
import { deleteStoragePath } from '../services/storageFiles';
import { exportToCsv } from '../utils/exportCsv';
import { printReport } from '../utils/printReport';
import { compareSiteNames } from '../utils/sortSites';
import { compareAssetCodes } from '../utils/sortAssets';
import { nextVerificationDate, responsibilityVerificationStatus } from '../utils/responsibilityVerification';
import { assetActIndicator } from '../utils/actAvailability';
import { useAssetTypes } from '../hooks/useAssetTypes';
import { assetTypeName, supportsAssetHardware, type AssetTypeOption } from '../utils/assetTypes';
import AssetTypesDialog from '../components/AssetTypesDialog';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';

const statusLabel: Record<Status, string> = {
  bodega: 'Bodega',
  asignado: 'Asignado',
  mantenimiento: 'Mantenimiento',
  baja: 'De baja',
};

const MAX_ASSET_IMAGE_SIZE = 5 * 1024 * 1024;
const supportedAssetImageExtensions = /\.(avif|gif|jpe?g|png|webp)$/i;

const getAssetImageValidationMessage = (file?: File | null) => {
  if (!file) return '';
  const isImage = file.type.startsWith('image/') || supportedAssetImageExtensions.test(file.name);
  if (!isImage) return 'La foto debe ser una imagen válida (JPG, PNG, WEBP, GIF o AVIF).';
  if (file.size >= MAX_ASSET_IMAGE_SIZE) return 'La foto debe pesar menos de 5 MB.';
  return '';
};

const statusColor = (status: Status) => {
  switch (status) {
    case 'asignado':
      return 'success';
    case 'bodega':
      return 'info';
    case 'mantenimiento':
      return 'warning';
    case 'baja':
      return 'error';
    default:
      return 'default';
  }
};

const assetReportColumns = [
  { key: 'ActivoFijo', label: 'Activo fijo' },
  { key: 'Tipo', label: 'Tipo' },
  { key: 'Marca', label: 'Marca' },
  { key: 'Modelo', label: 'Modelo' },
  { key: 'Serial', label: 'Serial' },
  { key: 'Sede', label: 'Sede' },
  { key: 'Estado', label: 'Estado' },
  { key: 'AsignadoA', label: 'Asignado a' },
  { key: 'Cargo', label: 'Cargo' },
  { key: 'Costo', label: 'Costo' },
  { key: 'MotivoBaja', label: 'Motivo de baja' },
  { key: 'FechaBaja', label: 'Fecha de baja' },
] as const;

type AssetTableProps = {
  assets: Asset[];
  sites: Site[];
  types: AssetTypeOption[];
  acts: Act[] | null;
  canWrite: boolean;
  onView: (asset: Asset) => void;
  onEdit: (asset: Asset) => void;
  onAssign: (asset: Asset) => void;
  onReturn: (asset: Asset) => void;
  onDecommission: (asset: Asset) => void;
};

const AssetActions = ({ asset, canWrite, onView, onEdit, onAssign, onReturn, onDecommission }: Omit<AssetTableProps, 'assets' | 'sites' | 'types' | 'acts'> & { asset: Asset }) => (
  <Stack direction="row" useFlexGap spacing={0.5} alignItems="center" justifyContent="flex-end" flexWrap="nowrap">
    <Tooltip title="Ver detalle">
      <IconButton onClick={() => onView(asset)} aria-label={`Ver detalle de ${asset.fixedAssetId || 'activo'}`} size="small"><VisibilityOutlinedIcon fontSize="small" /></IconButton>
    </Tooltip>
    {canWrite && asset.status !== 'baja' && (
      <>
        <Tooltip title="Editar">
          <IconButton onClick={() => onEdit(asset)} aria-label={`Editar ${asset.fixedAssetId || 'activo'}`} size="small"><EditOutlinedIcon fontSize="small" /></IconButton>
        </Tooltip>
        {asset.status === 'bodega' && (
          <Tooltip title="Asignar">
            <IconButton onClick={() => onAssign(asset)} aria-label={`Asignar ${asset.fixedAssetId || 'activo'}`} size="small"><PersonAddAltOutlinedIcon fontSize="small" /></IconButton>
          </Tooltip>
        )}
        {asset.status === 'asignado' && (
          <Tooltip title="Retornar a bodega">
            <IconButton onClick={() => onReturn(asset)} aria-label={`Retornar ${asset.fixedAssetId || 'activo'} a bodega`} size="small"><KeyboardReturnOutlinedIcon fontSize="small" /></IconButton>
          </Tooltip>
        )}
        {asset.status === 'asignado' && <Tooltip title="Actas y cambio de responsable"><IconButton component={RouterLink}
          to={`/acts?buscar=${encodeURIComponent(asset.fixedAssetId)}`} aria-label={`Actas de ${asset.fixedAssetId}`} size="small"><PersonAddAltOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
        <Button onClick={() => onDecommission(asset)} aria-label={`Dar de baja ${asset.fixedAssetId || 'activo'}`} size="small" variant="outlined" color="error" startIcon={<BlockOutlinedIcon />} sx={{ minWidth: 0, whiteSpace: 'nowrap' }}>Baja</Button>
      </>
    )}
  </Stack>
);

const assetHardware = (asset: Asset) => supportsAssetHardware(asset.type)
  ? [asset.processor && `CPU: ${asset.processor}`, asset.ram && `RAM: ${asset.ram}`, asset.storage && `DISCO: ${asset.storage}`].filter(Boolean).join(' · ') || '—'
  : '—';

const assetSectionSx = {
  p: { xs: 2, sm: 2.25 },
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: '12px',
  bgcolor: 'background.paper',
  height: '100%',
};

const AssetStatus = ({ asset, acts }: { asset: Asset; acts: Act[] | null }) => (
  <Stack spacing={0.5} alignItems="flex-start" sx={{ minWidth: 0 }}>
    <Chip size="small" label={statusLabel[asset.status]} color={statusColor(asset.status) as any} sx={{ fontWeight: 700, fontSize: '0.72rem', maxWidth: '100%' }} />
    {asset.currentAssignment && <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>Asignado a: {asset.currentAssignment.assignedToName}</Typography>}
    {asset.status === 'asignado' && acts && <Typography variant="caption" color="text.secondary">{assetActIndicator(asset, acts)}</Typography>}
    {asset.status === 'baja' && asset.decommissionReason && <Typography variant="caption" color="error.main" sx={{ maxWidth: 240, overflowWrap: 'anywhere' }}>{asset.decommissionReason}</Typography>}
  </Stack>
);

const AssetTable = React.memo(function AssetTable({ assets, sites, types, acts, canWrite, onView, onEdit, onAssign, onReturn, onDecommission }: AssetTableProps) {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const visibleAssets = assets.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  useEffect(() => {
    setPage(0);
  }, [assets]);

  return (
    <>
    <Box sx={{ display: { xs: 'none', lg: 'block' }, overflowX: 'auto' }}>
    <Table size="small" sx={{ minWidth: 850, tableLayout: 'fixed', '& .MuiTableCell-root': { px: 1.25, py: 1.25 }, '& .MuiTableCell-head': { fontWeight: 700, fontSize: '0.75rem', whiteSpace: 'nowrap' } }}>
      <colgroup>
        <col style={{ width: '10%' }} />
        <col style={{ width: '21%' }} />
        <col style={{ width: '17%' }} />
        <col style={{ width: '15%' }} />
        <col style={{ width: '15%' }} />
        <col style={{ width: 165 }} />
      </colgroup>
      <TableHead>
        <TableRow>
          <TableCell sx={{ fontWeight: 800 }}>Activo / tipo</TableCell>
          <TableCell sx={{ fontWeight: 800 }}>Equipo</TableCell>
          <TableCell sx={{ fontWeight: 800 }}>Ubicación</TableCell>
          <TableCell sx={{ fontWeight: 800 }}>Hardware</TableCell>
          <TableCell sx={{ fontWeight: 800 }}>Estado</TableCell>
          <TableCell sx={{ fontWeight: 800 }} align="right">
            Acciones
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {visibleAssets.map((asset) => {
          const siteName = sites.find((s) => s.id === asset.siteId)?.name || 'Sin sede';
          const hardware = assetHardware(asset);

          return (
            <TableRow key={asset.id} hover>
              <TableCell>
                <Typography variant="subtitle2" sx={{ fontWeight: 750, color: 'primary.main', overflowWrap: 'anywhere' }}>
                  {asset.fixedAssetId || 'PEND'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {assetTypeName(asset.type, types)}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                  {asset.brand} {asset.model}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  S/N: {asset.serial}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{siteName}</Typography>
              </TableCell>
              <TableCell>
                <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  {hardware || '—'}
                </Typography>
              </TableCell>
              <TableCell>
                <AssetStatus asset={asset} acts={acts} />
              </TableCell>
              <TableCell align="right">
                <AssetActions asset={asset} canWrite={canWrite} onView={onView} onEdit={onEdit} onAssign={onAssign} onReturn={onReturn} onDecommission={onDecommission} />
              </TableCell>
            </TableRow>
          );
        })}

        {assets.length === 0 && (
          <TableRow>
            <TableCell colSpan={6} sx={{ py: 6 }}>
              <Typography variant="body2" color="text.secondary" align="center">
                No se encontraron activos.
              </Typography>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
    </Box>
    <Box sx={{ display: { xs: 'block', lg: 'none' }, px: 2 }}>
      {visibleAssets.map((asset) => {
        const siteName = sites.find((site) => site.id === asset.siteId)?.name || 'Sin sede';
        return (
          <Box key={asset.id} sx={{ py: 2, borderBottom: 1, borderColor: 'divider' }}>
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" color="primary.main" sx={{ fontWeight: 750, overflowWrap: 'anywhere' }}>{asset.fixedAssetId || 'PEND'}</Typography>
                <Typography variant="caption" color="text.secondary">{assetTypeName(asset.type, types)}</Typography>
              </Box>
              <AssetStatus asset={asset} acts={acts} />
            </Stack>
            <Typography variant="body2" sx={{ fontWeight: 700, mt: 1.25, overflowWrap: 'anywhere' }}>{asset.brand} {asset.model}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>S/N: {asset.serial}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, overflowWrap: 'anywhere' }}>Sede: {siteName}</Typography>
            {assetHardware(asset) !== '—' && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>{assetHardware(asset)}</Typography>}
            <Box sx={{ mt: 1 }}><AssetActions asset={asset} canWrite={canWrite} onView={onView} onEdit={onEdit} onAssign={onAssign} onReturn={onReturn} onDecommission={onDecommission} /></Box>
          </Box>
        );
      })}
      {assets.length === 0 && <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 6 }}>No se encontraron activos.</Typography>}
    </Box>
    <TablePagination
      component="div"
      count={assets.length}
      page={page}
      rowsPerPage={rowsPerPage}
      rowsPerPageOptions={[25, 50, 100]}
      labelRowsPerPage="Filas por página"
      labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
      sx={{ '& .MuiTablePagination-toolbar': { flexWrap: 'wrap', justifyContent: 'flex-end', minHeight: 56 }, '& .MuiTablePagination-spacer': { display: { xs: 'none', sm: 'block' } } }}
      onPageChange={(_event, nextPage) => setPage(nextPage)}
      onRowsPerPageChange={(event) => {
        setRowsPerPage(Number(event.target.value));
        setPage(0);
      }}
    />
    </>
  );
});

const Assets = () => {
  const { role, profile } = useAuth();
  const theme = useTheme();
  const canWrite = role === 'admin' || role === 'tech';
  const isAdmin = role === 'admin';
  const { types: assetTypes, ready: assetTypesReady, error: assetTypesError } = useAssetTypes();
  const [typesOpen, setTypesOpen] = useState(false);
  const [verificationOpen, setVerificationOpen] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationError, setVerificationError] = useState('');
  const [verifications, setVerifications] = useState<ResponsibilityVerification[]>([]);
  const [verificationPendingOnly, setVerificationPendingOnly] = useState(true);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [actRecords, setActRecords] = useState<Act[] | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [filterText, setFilterText] = useState('');
  const [selectedSiteFilter, setSelectedSiteFilter] = useState('');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<AssetType | ''>('');
  const [assetViewFilter, setAssetViewFilter] = useState<'active' | 'baja' | 'all'>('active');
  const deferredFilterText = useDeferredValue(filterText);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | 'view'>('create');
  const [moveSiteOpen, setMoveSiteOpen] = useState(false);
  const [moveSiteId, setMoveSiteId] = useState('');
  const [movingSite, setMovingSite] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignAsset, setAssignAsset] = useState<Asset | null>(null);

  const [returnOpen, setReturnOpen] = useState(false);
  const [returnAsset, setReturnAsset] = useState<Asset | null>(null);

  const [deleteImageOpen, setDeleteImageOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState('');
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [resetInventoryOpen, setResetInventoryOpen] = useState(false);
  const [resetInventoryConfirm, setResetInventoryConfirm] = useState('');
  const [resettingInventory, setResettingInventory] = useState(false);
  const [loadingResetAnalysis, setLoadingResetAnalysis] = useState(false);
  const [resetAnalysis, setResetAnalysis] = useState<PreviewSiteInventoryResetOutput | null>(null);
  const [resetAnalysisError, setResetAnalysisError] = useState('');
  const [decommissionOpen, setDecommissionOpen] = useState(false);
  const [decommissionTarget, setDecommissionTarget] = useState<Asset | null>(null);
  const [decommissionReason, setDecommissionReason] = useState('');
  const [decommissionSaving, setDecommissionSaving] = useState(false);

  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'error' }>({
    open: false,
    message: '',
    severity: 'warning',
  });

  const initialFormState: Partial<Asset> = {
    type: 'laptop',
    status: 'bodega',
    siteId: '',
    brand: '',
    model: '',
    serial: '',
    purchaseDate: '',
    cost: 0,
    processor: '',
    ram: '',
    storage: '',
    os: '',
    monitorBrand: '',
    monitorSize: '',
    monitorSerial: '',
    notes: '',
    imageUrl: '',
  };

  const [formData, setFormData] = useState<Partial<Asset>>(initialFormState);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageUploadPct, setImageUploadPct] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  const [assignmentData, setAssignmentData] = useState({ name: '', position: '', responsible: '' });
  const [inlineAssignment, setInlineAssignment] = useState({ name: '', position: '', responsible: '' });
  const originalAssetRef = useRef<Asset | null>(null);

  const [assetMaintenances, setAssetMaintenances] = useState<Maintenance[]>([]);
  const loadMaintenances = useCallback(async (assetId: string) => {
    const all = await getMaintenances();
    const forAsset = all.filter(m => m.assetId === assetId && !m.isDeleted).sort((a, b) => (b.scheduledDate || '').localeCompare(a.scheduledDate || ''));
    setAssetMaintenances(forAsset.slice(0, 3)); // top 3
  }, []);

  const clearFilters = () => {
    setFilterText('');
    setSelectedSiteFilter('');
    setSelectedTypeFilter('');
    setAssetViewFilter('active');
  };

  const selectedSite = useMemo(
    () => sites.find((site) => site.id === selectedSiteFilter) || null,
    [sites, selectedSiteFilter]
  );
  const verificationAssets = useMemo(() => assets.filter((asset) => asset.status === 'asignado' && asset.currentAssignment
    && (!selectedSiteFilter || asset.siteId === selectedSiteFilter)
    && (!verificationPendingOnly || responsibilityVerificationStatus(asset, verifications.find((record) => record.id === asset.id)) === 'pending')),
  [assets, selectedSiteFilter, verificationPendingOnly, verifications]);
  const sortedFilterSites = useMemo(() => sites.slice().sort(compareSiteNames), [sites]);
  const filterAssetTypes = useMemo(() => {
    const known = new Set(assetTypes.map((type) => type.id));
    const historical = [...new Set(assets.map((asset) => asset.type).filter((id) => id && !known.has(id)))];
    return [...assetTypes.filter((type) => type.active || assets.some((asset) => asset.type === type.id)),
      ...historical.map((id) => ({ id, name: id, active: false }))];
  }, [assetTypes, assets]);

  const bodegaAssetsForSite = useMemo(
    () => assets.filter((asset) => asset.siteId === selectedSiteFilter && asset.status === 'bodega'),
    [assets, selectedSiteFilter]
  );

  const siteAssetsForReset = useMemo(
    () => assets.filter((asset) => asset.siteId === selectedSiteFilter),
    [assets, selectedSiteFilter]
  );

  const bulkConfirmPhrase = useMemo(() => {
    const prefix = selectedSite?.prefix ? selectedSite.prefix.toUpperCase() : '';
    return prefix ? `DAR DE BAJA ${prefix}` : 'DAR DE BAJA';
  }, [selectedSite]);

  const resetInventoryPhrase = useMemo(() => {
    const prefix = selectedSite?.prefix ? selectedSite.prefix.toUpperCase() : '';
    return prefix ? `REINICIAR INVENTARIO ${prefix}` : 'REINICIAR INVENTARIO';
  }, [selectedSite]);

  const loadData = async () => {
    const [a, s, records] = await Promise.all([getAssets(), getSites(), getActs({ requireServer: true }).catch(() => null)]);
    setAssets(a);
    setSites(s);
    setActRecords(records);
  };

  const openVerification = async () => {
    setVerificationOpen(true);
    setVerificationBusy(true);
    setVerificationError('');
    try {
      const [latestAssets, records] = await Promise.all([getAssets(), getResponsibilityVerifications()]);
      setAssets(latestAssets);
      setVerifications(records);
    } catch {
      setVerificationError('No se pudieron consultar las verificaciones. Revisa la conexión y vuelve a intentarlo.');
    } finally { setVerificationBusy(false); }
  };

  const verifyAsset = async (asset: Asset) => {
    if (!window.confirm(`¿Confirmaste por fuera del sistema que ${asset.currentAssignment?.assignedToName} sigue siendo responsable de ${asset.fixedAssetId}?`)) return;
    setVerificationBusy(true);
    setVerificationError('');
    try {
      await confirmResponsibility(asset, profile?.uid);
      setVerifications(await getResponsibilityVerifications());
    } catch (error) {
      setVerificationError(error instanceof Error ? error.message : 'No se pudo guardar la verificación.');
    } finally { setVerificationBusy(false); }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredAssets = useMemo(() => {
    const search = deferredFilterText.trim().toLowerCase();
    const matchingAssets = assets.filter((a) => {
      const assignedTo = a.currentAssignment?.assignedToName?.toLowerCase?.() || '';
      const matchesText =
        !search ||
        a.serial.toLowerCase().includes(search) ||
        a.model.toLowerCase().includes(search) ||
        (a.fixedAssetId && a.fixedAssetId.toLowerCase().includes(search)) ||
        (assignedTo && assignedTo.includes(search));
      const matchesSite = selectedSiteFilter ? a.siteId === selectedSiteFilter : true;
      const matchesType = selectedTypeFilter ? a.type === selectedTypeFilter : true;
      const matchesView =
        assetViewFilter === 'all' ||
        (assetViewFilter === 'baja' ? a.status === 'baja' : a.status !== 'baja');
      return matchesText && matchesSite && matchesType && matchesView;
    });
    return selectedSiteFilter ? matchingAssets.sort(compareAssetCodes) : matchingAssets;
  }, [assets, deferredFilterText, selectedSiteFilter, selectedTypeFilter, assetViewFilter]);

  const inventoryReportRows = useMemo(
    () => filteredAssets.map((asset) => {
      const site = sites.find((siteItem) => siteItem.id === asset.siteId);
      return {
        ActivoFijo: asset.fixedAssetId,
        Tipo: assetTypeName(asset.type, assetTypes),
        Marca: asset.brand,
        Modelo: asset.model,
        Serial: asset.serial,
        Sede: site?.name || '',
        Estado: asset.status,
        AsignadoA: asset.currentAssignment?.assignedToName || '',
        Cargo: asset.currentAssignment?.assignedToPosition || '',
        Costo: asset.cost || 0,
        MotivoBaja: asset.decommissionReason || '',
        FechaBaja: asset.decommissionedAt ? new Date(asset.decommissionedAt).toLocaleString('es-CO') : '',
      };
    }),
    [filteredAssets, sites, assetTypes],
  );

  const inventoryReportName = assetViewFilter === 'baja' ? 'Activos_De_Baja' : 'Activos';

  const nextFixedIdPreview = useMemo(() => {
    if (!formData.siteId) return '';
    const site = sites.find((s) => s.id === formData.siteId);
    if (!site) return '';
    const nextSeq = (site.assetSeq ?? 0) + 1;
    return `${site.prefix}-${String(nextSeq).padStart(3, '0')}`;
  }, [formData.siteId, sites]);

  const hasHardware = supportsAssetHardware(formData.type);
  const isDesktop = formData.type === 'desktop';
  const isViewMode = editorMode === 'view';
  const readOnly = !canWrite || isViewMode;

  const openCreate = () => {
    setEditingId(null);
    setEditorMode('create');
    originalAssetRef.current = null;
    setFormData({ ...initialFormState, type: assetTypes.find((type) => type.active)?.id || '' });
    setInlineAssignment({ name: '', position: '', responsible: '' });
    setPreviewImage(null);
    setImageFile(null);
    setImageUploadPct(0);
    setEditorOpen(true);
  };

  const openEdit = useCallback((asset: Asset) => {
    setEditingId(asset.id);
    setEditorMode('edit');
    originalAssetRef.current = asset;
    setFormData(asset);
    setInlineAssignment({
      name: asset.currentAssignment?.assignedToName ?? '',
      position: asset.currentAssignment?.assignedToPosition ?? '',
      responsible: asset.currentAssignment?.assignedToResponsible ?? '',
    });
    setMoveSiteId(asset.siteId);
    setPreviewImage(asset.imageUrl || null);
    setImageFile(null);
    setImageUploadPct(0);
    setEditorOpen(true);
    loadMaintenances(asset.id);
  }, []);

  const openView = useCallback((asset: Asset) => {
    setEditingId(asset.id);
    setEditorMode('view');
    originalAssetRef.current = asset;
    setFormData(asset);
    setInlineAssignment({
      name: asset.currentAssignment?.assignedToName ?? '',
      position: asset.currentAssignment?.assignedToPosition ?? '',
      responsible: asset.currentAssignment?.assignedToResponsible ?? '',
    });
    setMoveSiteId(asset.siteId);
    setPreviewImage(asset.imageUrl || null);
    setImageFile(null);
    setImageUploadPct(0);
    setEditorOpen(true);
    loadMaintenances(asset.id);
  }, []);

  const closeEditor = () => {
    if (previewImage?.startsWith('blob:')) {
      URL.revokeObjectURL(previewImage);
    }
    setEditorOpen(false);
    setEditingId(null);
    setEditorMode('create');
    originalAssetRef.current = null;
    setFormData(initialFormState);
    setInlineAssignment({ name: '', position: '', responsible: '' });
    setMoveSiteOpen(false);
    setMoveSiteId('');
    setMovingSite(false);
    setPreviewImage(null);
    setImageFile(null);
    setImageUploadPct(0);
    setSaving(false);
  };

  const openMoveSite = () => {
    if (!editingId) return;
    setMoveSiteId(String(formData.siteId || ''));
    setMoveSiteOpen(true);
  };

  const handleConfirmMoveSite = async () => {
    if (!editingId) return;
    const nextSiteId = String(moveSiteId || '').trim();
    if (!nextSiteId) {
      setSnackbar({ open: true, message: 'Seleccione una sede.', severity: 'warning' });
      return;
    }
    if (nextSiteId === String(formData.siteId || '')) {
      setMoveSiteOpen(false);
      return;
    }

    try {
      setMovingSite(true);
      const result = await moveAssetToSite(editingId, nextSiteId, profile?.uid);
      if (result.changed) {
        setFormData((prev) => ({
          ...prev,
          siteId: result.siteId,
          fixedAssetId: result.fixedAssetId,
        }));
        setSnackbar({ open: true, message: `Sede actualizada. Nuevo código: ${result.fixedAssetId}`, severity: 'success' });
        loadData();
      }
      setMoveSiteOpen(false);
    } catch (error) {
      console.error('Move site error:', error);
      setSnackbar({ open: true, message: 'No se pudo cambiar la sede del activo.', severity: 'error' });
    } finally {
      setMovingSite(false);
    }
  };

  const handleImageChange = (file?: File) => {
    if (!file) return;
    const validationMessage = getAssetImageValidationMessage(file);
    if (validationMessage) {
      setSnackbar({ open: true, message: validationMessage, severity: 'warning' });
      return;
    }
    if (previewImage?.startsWith('blob:')) {
      URL.revokeObjectURL(previewImage);
    }
    setImageFile(file);
    setImageUploadPct(0);
    setPreviewImage(URL.createObjectURL(file));
  };

  const clearSelectedImage = () => {
    if (previewImage?.startsWith('blob:')) {
      URL.revokeObjectURL(previewImage);
    }
    setImageFile(null);
    setImageUploadPct(0);
    setPreviewImage(formData.imageUrl || null);
  };

  const handleDeleteImage = async () => {
    if (!canWrite) return;
    if (!editingId) {
      clearSelectedImage();
      setFormData((prev) => ({ ...prev, imageUrl: '', imagePath: '' }));
      setDeleteImageOpen(false);
      return;
    }

    try {
      setSaving(true);
      const path = String(formData.imagePath || '').trim();
      // Primero se elimina la referencia en Firestore. Así un fallo de Storage
      // no deja la interfaz apuntando a una imagen que ya no existe.
      await updateAsset(editingId, { imageUrl: null, imagePath: null } as any, profile?.uid);
      setFormData((prev) => ({ ...prev, imageUrl: '', imagePath: '' }));
      setPreviewImage(null);
      setImageFile(null);
      if (path) {
        await deleteStoragePath(path).catch((error) => {
          console.warn('La referencia se eliminó, pero no se pudo borrar el archivo de Storage:', error);
        });
      }
      setSnackbar({ open: true, message: 'Imagen eliminada.', severity: 'success' });
    } catch (error) {
      console.error('Delete asset image error:', error);
      setSnackbar({ open: true, message: 'No se pudo eliminar la imagen.', severity: 'error' });
    } finally {
      setSaving(false);
      setDeleteImageOpen(false);
    }
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;

    if (!formData.siteId) {
      setSnackbar({ open: true, message: 'Seleccione una sede.', severity: 'warning' });
      return;
    }
    const typeChanged = !editingId || originalAssetRef.current?.type !== formData.type;
    if (typeChanged && (!assetTypesReady || !assetTypes.some((type) => type.id === formData.type && type.active))) {
      setSnackbar({ open: true, message: 'Selecciona un tipo de equipo activo y verifica la conexión al catálogo.', severity: 'warning' });
      return;
    }
    if (!formData.brand || !formData.model || !formData.serial) {
      setSnackbar({ open: true, message: 'Complete marca, modelo y serial.', severity: 'warning' });
      return;
    }
    if (formData.status === 'asignado') {
      if (!inlineAssignment.name.trim() || !inlineAssignment.position.trim() || !inlineAssignment.responsible.trim()) {
        setSnackbar({ open: true, message: 'Para estado Asignado, complete Nombre completo, Cargo y Responsable.', severity: 'warning' });
        return;
      }
    }

    const imageValidationMessage = getAssetImageValidationMessage(imageFile);
    if (imageValidationMessage) {
      setSnackbar({ open: true, message: imageValidationMessage, severity: 'warning' });
      return;
    }

    const dataToSave: any = { ...formData };

    if (dataToSave.type !== 'desktop') {
      delete dataToSave.monitorBrand;
      delete dataToSave.monitorSize;
      delete dataToSave.monitorSerial;
    }
    if (!supportsAssetHardware(dataToSave.type)) {
      delete dataToSave.processor;
      delete dataToSave.ram;
      delete dataToSave.storage;
      delete dataToSave.os;
    }

    if (dataToSave.status === 'asignado') {
      const existingAssignedAt = dataToSave.currentAssignment?.assignedAt;
      const existingAssignedToDoc = dataToSave.currentAssignment?.assignedToDoc;
      dataToSave.currentAssignment = {
        assignedToName: inlineAssignment.name.trim(),
        assignedToPosition: inlineAssignment.position.trim(),
        assignedToResponsible: inlineAssignment.responsible.trim(),
        assignedAt: typeof existingAssignedAt === 'number' ? existingAssignedAt : Date.now(),
        ...(typeof existingAssignedToDoc === 'string'
          ? { assignedToDoc: existingAssignedToDoc }
          : {}),
      };
    } else {
      dataToSave.currentAssignment = null;
    }

    let uploadedImagePath = '';
    let previousImagePath = '';
    let createdAssetId = '';
    let imageMetadataSaved = false;
    let savePhase = 'validación';

    const originalAsset = originalAssetRef.current;
    const assignmentChanged = Boolean(
      editingId
      && originalAsset
      && JSON.stringify(dataToSave.currentAssignment ?? null) !== JSON.stringify(originalAsset.currentAssignment ?? null),
    );
    const editableFields = [
      'type', 'status', 'siteId', 'brand', 'model', 'serial', 'internalPlate',
      'purchaseDate', 'cost', 'processor', 'ram', 'storage', 'os',
      'monitorBrand', 'monitorSize', 'monitorSerial', 'notes',
    ] as const;
    const otherFieldsChanged = Boolean(
      editingId
      && originalAsset
      && editableFields.some((field) => JSON.stringify(dataToSave[field]) !== JSON.stringify(originalAsset[field])),
    );

    try {
      setSaving(true);

      if (editingId) {
        const { id, fixedAssetId, createdAt, ...updatePayload } = dataToSave;

        if (imageFile) {
          savePhase = 'subida de imagen';
          previousImagePath = String(formData.imagePath || '').trim();
          const ts = Date.now();
          const result = await uploadFileToStorage(
            `assets/${editingId}/photos/${ts}-${imageFile.name}`,
            imageFile,
            setImageUploadPct
          );
          uploadedImagePath = result.path;

          // Guardar primero la foto evita que la validación estricta de campos
          // antiguos del activo bloquee el cambio de imagen.
          savePhase = 'guardar metadatos de imagen';
          await updateAsset(editingId, { imageUrl: result.url, imagePath: result.path }, profile?.uid);
          imageMetadataSaved = true;

          if (previousImagePath && previousImagePath !== uploadedImagePath) {
            await deleteStoragePath(previousImagePath).catch(() => undefined);
          }
        }

        delete updatePayload.imageUrl;
        delete updatePayload.imagePath;
        try {
          if (assignmentChanged && !otherFieldsChanged && dataToSave.status === 'asignado') {
            savePhase = 'guardar asignación';
            await updateAssetAssignment(editingId, dataToSave.currentAssignment as Assignment, profile?.uid);
          } else if (otherFieldsChanged || assignmentChanged) {
            savePhase = 'guardar datos del activo';
            await updateAsset(editingId, updatePayload, profile?.uid);
          }
        } catch (assetUpdateError) {
          if (!imageMetadataSaved) throw assetUpdateError;

          console.error('Asset fields update after image error:', assetUpdateError);
          setSnackbar({
            open: true,
            message: 'Foto actualizada. Algunos datos antiguos no se pudieron actualizar.',
            severity: 'warning',
          });
          closeEditor();
          loadData();
          return;
        }

        setSnackbar({ open: true, message: 'Activo actualizado.', severity: 'success' });
      } else {
        const { id, fixedAssetId, createdAt, imageUrl, imagePath, ...createPayload } = dataToSave;
        savePhase = 'crear activo';
        const docRef: any = await addAsset(createPayload as any, profile?.uid);
        createdAssetId = docRef.id;

        if (imageFile) {
          savePhase = 'subida de imagen';
          const ts = Date.now();
          const result = await uploadFileToStorage(
            `assets/${docRef.id}/photos/${ts}-${imageFile.name}`,
            imageFile,
            setImageUploadPct
          );
          uploadedImagePath = result.path;
          savePhase = 'guardar metadatos de imagen';
          await updateAsset(docRef.id, { imageUrl: result.url, imagePath: result.path }, profile?.uid);
        }

        setSnackbar({ open: true, message: 'Activo creado.', severity: 'success' });
      }
      closeEditor();
      loadData();
    } catch (error) {
      if (uploadedImagePath) {
        await deleteStoragePath(uploadedImagePath).catch(() => undefined);
      }
      const errorCode = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code || '') : '';
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('Error saving asset:', { phase: savePhase, code: errorCode, message: errorMessage }, error);
      const message = errorCode.startsWith('storage/')
        ? createdAssetId
          ? 'El activo fue creado, pero la foto no pudo cargarse. Verifica que sea una imagen menor de 5 MB.'
          : 'La foto no pudo cargarse. Verifica que sea una imagen menor de 5 MB.'
        : createdAssetId && imageFile
          ? 'El activo fue creado, pero no se pudo guardar la foto.'
          : 'No se pudo guardar el activo.';
      setSnackbar({ open: true, message, severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const openAssign = useCallback((asset: Asset) => {
    setAssignAsset(asset);
    setAssignmentData({ name: '', position: '', responsible: '' });
    setAssignOpen(true);
  }, []);

  const handleAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignAsset) return;

    if (!assignmentData.name || !assignmentData.position || !assignmentData.responsible) {
      setSnackbar({ open: true, message: 'Complete nombre completo, cargo y responsable.', severity: 'warning' });
      return;
    }

    const newAssignment: Assignment = {
      assignedToName: assignmentData.name,
      assignedToPosition: assignmentData.position,
      assignedToResponsible: assignmentData.responsible,
      assignedAt: Date.now(),
    };

    await updateAsset(assignAsset.id, {
      status: 'asignado',
      currentAssignment: newAssignment,
    }, profile?.uid);

    setAssignOpen(false);
    setAssignAsset(null);
    setSnackbar({ open: true, message: 'Activo asignado.', severity: 'success' });
    loadData();
  };

  const confirmReturn = useCallback((asset: Asset) => {
    setReturnAsset(asset);
    setReturnOpen(true);
  }, []);

  const openDecommission = useCallback((asset: Asset) => {
    setDecommissionTarget(asset);
    setDecommissionReason('');
    setDecommissionOpen(true);
  }, []);

  const closeDecommission = useCallback(() => {
    if (decommissionSaving) return;
    setDecommissionOpen(false);
    setDecommissionTarget(null);
    setDecommissionReason('');
  }, [decommissionSaving]);

  const handleDecommission = async () => {
    if (!canWrite || !decommissionTarget) return;
    const reason = decommissionReason.trim();
    if (reason.length < 5) {
      setSnackbar({ open: true, message: 'Escribe un motivo de baja de al menos 5 caracteres.', severity: 'warning' });
      return;
    }

    try {
      setDecommissionSaving(true);
      await decommissionAsset(decommissionTarget.id, reason, profile?.uid);
      setSnackbar({ open: true, message: 'Equipo dado de baja correctamente.', severity: 'success' });
      setDecommissionOpen(false);
      setDecommissionTarget(null);
      setDecommissionReason('');
      await loadData();
    } catch (error) {
      console.error('Decommission asset error:', error);
      setSnackbar({ open: true, message: 'No se pudo dar de baja el equipo.', severity: 'error' });
    } finally {
      setDecommissionSaving(false);
    }
  };

  const openBulkDelete = useCallback(() => {
    setBulkDeleteConfirm('');
    setBulkDeleteOpen(true);
  }, []);

  const closeBulkDelete = useCallback(() => {
    setBulkDeleteOpen(false);
    setBulkDeleteConfirm('');
  }, []);

  const handleBulkDelete = async () => {
    if (!canWrite || !selectedSiteFilter) return;
    if (bodegaAssetsForSite.length === 0) {
      setSnackbar({ open: true, message: 'No hay activos en bodega para eliminar.', severity: 'warning' });
      return;
    }
    if (bulkDeleteConfirm.trim().toUpperCase() !== bulkConfirmPhrase) {
      setSnackbar({ open: true, message: 'La frase de confirmación no coincide.', severity: 'warning' });
      return;
    }

    try {
      setBulkDeleting(true);
      const assetIds = bodegaAssetsForSite.map((asset) => asset.id);
      await bulkDecommissionAssetsForSite(selectedSiteFilter, assetIds, profile?.uid);

      setSnackbar({ open: true, message: 'Activos dados de baja correctamente.', severity: 'success' });
      closeBulkDelete();
      loadData();
    } catch (error) {
      console.error('Bulk delete error:', error);
      setSnackbar({ open: true, message: 'No se pudieron dar de baja los activos.', severity: 'error' });
    } finally {
      setBulkDeleting(false);
    }
  };

  const loadResetAnalysis = useCallback(async () => {
    if (!selectedSiteFilter) return;
    setLoadingResetAnalysis(true);
    setResetAnalysisError('');
    try {
      const analysis = await previewSiteInventoryReset(selectedSiteFilter);
      setResetAnalysis(analysis);
    } catch (error) {
      console.error('Preview site inventory reset error:', error);
      setResetAnalysis(null);
      setResetAnalysisError(error instanceof Error ? error.message : 'No se pudo consultar la información relacionada.');
    } finally {
      setLoadingResetAnalysis(false);
    }
  }, [selectedSiteFilter]);

  const openResetInventory = useCallback(() => {
    setResetInventoryConfirm('');
    setResetAnalysis(null);
    setResetAnalysisError('');
    setResetInventoryOpen(true);
    void loadResetAnalysis();
  }, [loadResetAnalysis]);

  const closeResetInventory = useCallback(() => {
    if (resettingInventory) return;
    setResetInventoryOpen(false);
    setResetInventoryConfirm('');
    setResetAnalysis(null);
    setResetAnalysisError('');
  }, [resettingInventory]);

  const handleResetInventory = async () => {
    if (!isAdmin || !selectedSiteFilter) return;
    if (loadingResetAnalysis || !resetAnalysis) {
      setSnackbar({ open: true, message: 'Espera a que termine la consulta de dependencias.', severity: 'warning' });
      return;
    }
    if (resetAnalysis.blocking.length > 0) {
      setSnackbar({ open: true, message: 'Primero debes revisar o resolver la información que bloquea el reinicio.', severity: 'warning' });
      return;
    }
    if (resetInventoryConfirm.trim().toUpperCase() !== resetInventoryPhrase) {
      setSnackbar({ open: true, message: 'La frase de confirmación no coincide.', severity: 'warning' });
      return;
    }

    try {
      setResettingInventory(true);
      const result = await resetSiteInventory({
        siteId: selectedSiteFilter,
        confirmation: resetInventoryConfirm,
      });
      const storageMessage = result.storageCleanupPending
        ? ' Algunas fotos quedaron pendientes de limpieza en Storage.'
        : '';
      const actsMessage = result.retiredActs > 0
        ? ` ${result.retiredActs} acta(s) vinculada(s) se retiraron del módulo y quedaron en el respaldo recuperable.`
        : '';
      setSnackbar({
        open: true,
        message: `Inventario de ${selectedSite?.name || 'la sede'} reiniciado. ${result.deletedAssets} activo(s) eliminado(s); el próximo código será ${selectedSite?.prefix || 'GEN'}-001.${actsMessage}${storageMessage}`,
        severity: result.storageCleanupPending ? 'warning' : 'success',
      });
      closeResetInventory();
      await loadData();
    } catch (error) {
      console.error('Reset site inventory error:', error);
      const message = error instanceof Error ? error.message : 'No se pudo reiniciar el inventario de la sede.';
      setSnackbar({ open: true, message, severity: 'error' });
    } finally {
      setResettingInventory(false);
    }
  };

  const handleReturn = async () => {
    if (!returnAsset) return;
    await updateAsset(returnAsset.id, { status: 'bodega', currentAssignment: null }, profile?.uid);
    setReturnOpen(false);
    setReturnAsset(null);
    setSnackbar({ open: true, message: 'Activo retornado a bodega.', severity: 'success' });
    loadData();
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
            Inventario de activos
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Gestión de equipos, asignaciones y estados
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {isAdmin && <Button variant="outlined" startIcon={<SettingsOutlinedIcon />} onClick={() => setTypesOpen(true)}>Administrar tipos</Button>}
          {canWrite && <Button variant="outlined" onClick={() => void openVerification()}>Verificar responsables</Button>}
          {canWrite && <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate} disabled={!assetTypesReady || !assetTypes.some((type) => type.active)}>Nuevo activo</Button>}
        </Stack>
      </Stack>

      {assetTypesError && <Alert severity="error">No se pudo consultar el catálogo de tipos. Revisa la conexión antes de crear o cambiar el tipo de un equipo.</Alert>}
      {actRecords === null && <Alert severity="info">El estado de las actas no está disponible. Verifica la conexión para consultarlo.</Alert>}

      <Dialog open={verificationOpen} onClose={() => !verificationBusy && setVerificationOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Verificación trimestral de responsables</DialogTitle>
        <DialogContent>
          <Alert severity="info" sx={{ mb: 2 }}>Confirma únicamente después de consultar por fuera del sistema. Una asignación sin confirmar o vencida aparece pendiente.</Alert>
          <Button size="small" onClick={() => setVerificationPendingOnly((current) => !current)} sx={{ mb: 1 }}>
            {verificationPendingOnly ? 'Mostrar todos los asignados' : 'Mostrar solo pendientes'}
          </Button>
          {verificationError && <Alert severity="error" sx={{ mb: 2 }}>{verificationError}</Alert>}
          {verificationBusy && <LinearProgress />}
          {!verificationError && !verificationBusy && verificationAssets.length === 0 && <Typography variant="body2" color="text.secondary">No hay equipos en esta lista para la sede seleccionada.</Typography>}
          {!verificationError && verificationAssets.map((asset) => {
            const record = verifications.find((item) => item.id === asset.id);
            const current = responsibilityVerificationStatus(asset, record) === 'current';
            return <Stack key={asset.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
              <Box sx={{ flex: 1 }}><Typography variant="body2" fontWeight={700}>{asset.fixedAssetId} · {asset.currentAssignment?.assignedToName}</Typography>
                <Typography variant="caption" sx={{ display: 'block' }}>{sites.find((site) => site.id === asset.siteId)?.name || 'Sede'} · {current && record ? `Vigente hasta ${nextVerificationDate(record.verifiedAt.toDate())}` : 'Pendiente de verificar'}</Typography>
                {record?.verifiedAt?.toDate && <Typography variant="caption" color="text.secondary">Última confirmación registrada: {record.verifiedAt.toDate().toLocaleDateString('es-CO', { timeZone: 'America/Bogota' })}{!current ? ' (verifica si corresponde a la asignación actual)' : ''}</Typography>}</Box>
              <Button size="small" variant="outlined" disabled={verificationBusy} onClick={() => void verifyAsset(asset)}>Confirmar sin cambios</Button>
            </Stack>;
          })}
        </DialogContent>
        <DialogActions><Button disabled={verificationBusy} onClick={() => setVerificationOpen(false)}>Cerrar</Button></DialogActions>
      </Dialog>

      <Card>
        <CardContent>
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 38, height: 38, borderRadius: '10px', color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.09) }}><TuneOutlinedIcon fontSize="small" /></Box>
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 750 }}>Filtros de consulta</Typography>
              <Typography variant="caption" color="text.secondary">Encuentra equipos por código, serial, modelo o asignación</Typography>
            </Box>
          </Stack>
          <Grid container spacing={2} alignItems="center">
            <Grid size={{ xs: 12, sm: 6, lg: 4.5 }}>
              <TextField
                label="Buscar"
                size="small"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Serial, activo fijo, modelo..."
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
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <FormControl fullWidth size="small">
                <InputLabel id="filter-site">Sede</InputLabel>
                <Select
                  labelId="filter-site"
                  label="Sede"
                  value={selectedSiteFilter}
                  onChange={(e) => setSelectedSiteFilter(String(e.target.value))}
                >
                  <MenuItem value="">Todas</MenuItem>
                  {sortedFilterSites.map((site) => (
                    <MenuItem key={site.id} value={site.id}>
                      {site.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 2 }}>
              <FormControl fullWidth size="small">
                <InputLabel id="filter-type">Tipo</InputLabel>
                <Select
                  labelId="filter-type"
                  label="Tipo"
                  value={selectedTypeFilter}
                  onChange={(e) => setSelectedTypeFilter(e.target.value as AssetType | '')}
                >
                  <MenuItem value="">Todos</MenuItem>
                  {filterAssetTypes.map((type) => <MenuItem key={type.id} value={type.id}>{type.name}{!type.active ? ' (inactivo)' : ''}</MenuItem>)}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 2.5 }}>
              <FormControl fullWidth size="small">
                <InputLabel id="filter-view">Vista</InputLabel>
                <Select
                  labelId="filter-view"
                  label="Vista"
                  value={assetViewFilter}
                  onChange={(e) => setAssetViewFilter(e.target.value as 'active' | 'baja' | 'all')}
                >
                  <MenuItem value="active">En inventario</MenuItem>
                  <MenuItem value="baja">Equipos de baja</MenuItem>
                  <MenuItem value="all">Todos</MenuItem>
                </Select>
              </FormControl>
            </Grid>
          </Grid>
          {(filterText || selectedSiteFilter || selectedTypeFilter || assetViewFilter !== 'active') && (
            <Box sx={{ mt: 1.25, display: 'flex', justifyContent: 'flex-end' }}>
              <Button size="small" variant="text" onClick={clearFilters}>Restablecer filtros</Button>
            </Box>
          )}
        </CardContent>
      </Card>

      {(canWrite && selectedSiteFilter && (assetViewFilter !== 'baja' || isAdmin)) && (
        <Card sx={{ borderColor: alpha(theme.palette.error.main, 0.28) }}>
          <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Stack direction={{ xs: 'column', lg: 'row' }} spacing={1.5} alignItems={{ lg: 'center' }} justifyContent="space-between">
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 750 }}>Administración de sede</Typography>
                <Typography variant="caption" color="text.secondary">Operaciones para {selectedSite?.name || 'la sede seleccionada'}; requieren confirmación.</Typography>
              </Box>
              <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1}>
                {assetViewFilter !== 'baja' && (
                  <Button size="small" variant="outlined" color="error" startIcon={<BlockOutlinedIcon />} onClick={openBulkDelete} disabled={bodegaAssetsForSite.length === 0}>Dar de baja equipos en bodega</Button>
                )}
                {isAdmin && (
                  <Button size="small" variant="outlined" color="error" startIcon={<DeleteSweepOutlinedIcon />} onClick={openResetInventory} disabled={resettingInventory || (siteAssetsForReset.length === 0 && (selectedSite?.assetSeq ?? 0) === 0)}>Eliminar y reiniciar inventario de sede</Button>
                )}
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent sx={{ p: 0 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between" sx={{ px: 2.5, py: 2 }}>
            <Stack direction="row" spacing={1.25} alignItems="center">
              <Box sx={{ display: 'grid', placeItems: 'center', width: 38, height: 38, borderRadius: '10px', color: 'secondary.main', bgcolor: alpha(theme.palette.secondary.main, 0.1) }}><Inventory2OutlinedIcon fontSize="small" /></Box>
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 750, letterSpacing: '-0.015em' }}>Listado de activos</Typography>
                <Typography variant="caption" color="text.secondary">{filteredAssets.length.toLocaleString('es-CO')} {filteredAssets.length === 1 ? 'activo coincide' : 'activos coinciden'} con los filtros actuales</Typography>
              </Box>
            </Stack>
            <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<DownloadOutlinedIcon />}
                disabled={!inventoryReportRows.length}
                onClick={() => exportToCsv(inventoryReportName, inventoryReportRows)}
              >
                CSV
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<PrintOutlinedIcon />}
                disabled={!inventoryReportRows.length}
                onClick={() => printReport(`Reporte de inventario - ${inventoryReportName}`, assetReportColumns, inventoryReportRows)}
              >
                PDF / Imprimir
              </Button>
            </Stack>
          </Stack>
          <AssetTable
            assets={filteredAssets}
            acts={actRecords}
            sites={sites}
            types={assetTypes}
            canWrite={canWrite}
            onView={openView}
            onEdit={openEdit}
            onAssign={openAssign}
            onReturn={confirmReturn}
            onDecommission={openDecommission}
          />
        </CardContent>
      </Card>

      <AssetTypesDialog open={typesOpen} onClose={() => setTypesOpen(false)} types={assetTypes} ready={assetTypesReady} />
      <Dialog open={editorOpen} onClose={closeEditor} fullWidth maxWidth="lg" PaperProps={{ sx: { borderRadius: { xs: '12px', sm: '18px' }, maxHeight: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' }, m: { xs: 1.5, sm: 4 } } }}>
        <DialogTitle component="div" sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 2.5 }, pb: 1 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
            <Typography component="h2" variant="h6" sx={{ fontWeight: 900 }}>
              {isViewMode ? 'Detalle del activo' : editingId ? 'Editar activo' : 'Registrar nuevo activo'}
            </Typography>
            {isViewMode && <Chip size="small" label="Solo lectura" variant="outlined" />}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {isViewMode ? 'Consulta la información y el historial reciente del equipo.' : editingId ? 'Actualiza la información del equipo por secciones.' : 'Completa la información para incorporar un equipo al inventario.'}
          </Typography>
        </DialogTitle>
        <DialogContent sx={{ px: { xs: 2, sm: 3 }, bgcolor: 'action.hover' }}>
          <Box component="form" onSubmit={handleSaveAsset} sx={{ mt: 1 }}>
            {!canWrite && (
              <Alert severity="info" sx={{ mb: 2 }}>
                Modo solo lectura (Gerencia/Auditoría). No puedes crear o editar activos.
              </Alert>
            )}
            {formData.status === 'baja' && (
              <Alert severity="error" sx={{ mb: 2 }}>
                <strong>Equipo dado de baja.</strong>{' '}
                {formData.decommissionReason || 'No se registró un motivo.'}
                {formData.decommissionedAt && (
                  <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>
                    Fecha: {new Date(formData.decommissionedAt).toLocaleString('es-CO')}
                  </Typography>
                )}
              </Alert>
            )}

            <Grid container spacing={2} sx={readOnly ? { '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: theme.palette.text.primary }, '& .MuiSelect-select.Mui-disabled': { WebkitTextFillColor: theme.palette.text.primary } } : undefined}>
              <Grid size={{ xs: 12, md: 6, lg: 4 }}>
                <Box sx={assetSectionSx}>
                <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                  Información general
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>Ubicación, estado e identificación del equipo.</Typography>

                <FormControl fullWidth required sx={{ mb: 2 }}>
                  <InputLabel id="asset-site-label">Sede</InputLabel>
                  <Select
                    labelId="asset-site-label"
                    label="Sede"
                    value={formData.siteId || ''}
                    onChange={(e) => setFormData({ ...formData, siteId: String(e.target.value) })}
                    disabled={readOnly || !!editingId}
                  >
                    <MenuItem value="">Seleccione...</MenuItem>
                    {sortedFilterSites.map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name} ({s.prefix})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                {editingId && !readOnly && (
                  <Button variant="text" size="small" onClick={openMoveSite} sx={{ mb: 2, alignSelf: 'flex-start' }}>
                    Cambiar sede…
                  </Button>
                )}

                {!editingId && formData.siteId && (
                  <Alert severity="info" sx={{ mb: 2 }}>
                    Se generará código: <strong>{nextFixedIdPreview || '—'}</strong>
                  </Alert>
                )}

                <FormControl fullWidth sx={{ mb: 2 }}>
                  <InputLabel id="asset-type-label">Tipo</InputLabel>
                  <Select
                    labelId="asset-type-label"
                    label="Tipo"
                    value={formData.type || ''}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value as AssetType })}
                    disabled={readOnly || !assetTypesReady}
                  >
                    {assetTypes.filter((type) => type.active || (editingId && type.id === formData.type)).map((type) =>
                      <MenuItem key={type.id} value={type.id} disabled={!type.active}>{type.name}{!type.active ? ' (inactivo)' : ''}</MenuItem>)}
                    {editingId && formData.type && !assetTypes.some((type) => type.id === formData.type) &&
                      <MenuItem value={formData.type} disabled>{formData.type} (tipo anterior)</MenuItem>}
                  </Select>
                </FormControl>

                <FormControl fullWidth sx={{ mb: 2 }}>
                  <InputLabel id="asset-status-label">Estado</InputLabel>
                  <Select
                    labelId="asset-status-label"
                    label="Estado"
                    value={formData.status || 'bodega'}
                    onChange={(e) => {
                      const nextStatus = e.target.value as Status;
                      setFormData((prev) => ({
                        ...prev,
                        status: nextStatus,
                        ...(nextStatus !== 'asignado' ? { currentAssignment: null } : {}),
                      }));
                      if (nextStatus !== 'asignado') {
                        setInlineAssignment({ name: '', position: '', responsible: '' });
                      }
                    }}
                    disabled={readOnly}
                  >
                    <MenuItem value="bodega">Bodega</MenuItem>
                    <MenuItem value="asignado">Asignado</MenuItem>
                    <MenuItem value="mantenimiento">Mantenimiento</MenuItem>
                    <MenuItem value="baja">De baja</MenuItem>
                  </Select>
                </FormControl>

                {formData.status === 'asignado' && (
                  <Box
                    sx={{
                      mb: 2,
                      p: 2,
                      borderRadius: 4,
                      bgcolor: 'action.hover',
                      border: '1px solid',
                      borderColor: 'divider',
                    }}
                  >
                    <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                      Asignación
                    </Typography>
                    <Stack spacing={2}>
                      <TextField
                        label="Nombre completo"
                        value={inlineAssignment.name}
                        onChange={(e) => setInlineAssignment((prev) => ({ ...prev, name: e.target.value }))}
                        required
                        fullWidth
                        disabled={readOnly}
                      />
                      <TextField
                        label="Cargo"
                        value={inlineAssignment.position}
                        onChange={(e) => setInlineAssignment((prev) => ({ ...prev, position: e.target.value }))}
                        required
                        fullWidth
                        disabled={readOnly}
                      />
                      <TextField
                        label="Responsable"
                        value={inlineAssignment.responsible}
                        onChange={(e) => setInlineAssignment((prev) => ({ ...prev, responsible: e.target.value }))}
                        required
                        fullWidth
                        disabled={readOnly}
                      />
                    </Stack>
                  </Box>
                )}

                <TextField
                  label="Marca"
                  value={formData.brand || ''}
                  onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                  required
                  fullWidth
                  disabled={readOnly}
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="Modelo"
                  value={formData.model || ''}
                  onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                  required
                  fullWidth
                  disabled={readOnly}
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="Serial"
                  value={formData.serial || ''}
                  onChange={(e) => setFormData({ ...formData, serial: e.target.value })}
                  required
                  fullWidth
                  disabled={readOnly}
                  sx={{ mb: 2 }}
                />
                </Box>
              </Grid>

              <Grid size={{ xs: 12, md: 6, lg: 4 }}>
                <Box sx={assetSectionSx}>
                <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                  Compra y costos
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>Datos de adquisición y especificaciones técnicas.</Typography>
                <TextField
                  label="Fecha compra"
                  type="date"
                  value={formData.purchaseDate || ''}
                  onChange={(e) => setFormData({ ...formData, purchaseDate: e.target.value })}
                  InputLabelProps={{ shrink: true }}
                  disabled={readOnly}
                  fullWidth
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="Costo"
                  type="number"
                  value={formData.cost ?? ''}
                  onChange={(e) => setFormData({ ...formData, cost: Number(e.target.value) })}
                  disabled={readOnly}
                  fullWidth
                  sx={{ mb: 2 }}
                />

                <Divider sx={{ my: 2 }} />

                <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                  Hardware
                </Typography>
                <TextField
                  label="Procesador"
                  value={formData.processor || ''}
                  onChange={(e) => setFormData({ ...formData, processor: e.target.value })}
                  fullWidth
                  disabled={readOnly || !hasHardware}
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="RAM"
                  value={formData.ram || ''}
                  onChange={(e) => setFormData({ ...formData, ram: e.target.value })}
                  fullWidth
                  disabled={readOnly || !hasHardware}
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="Almacenamiento"
                  value={formData.storage || ''}
                  onChange={(e) => setFormData({ ...formData, storage: e.target.value })}
                  fullWidth
                  disabled={readOnly || !hasHardware}
                  sx={{ mb: 2 }}
                />
                <TextField
                  label="Sistema operativo"
                  value={formData.os || ''}
                  onChange={(e) => setFormData({ ...formData, os: e.target.value })}
                  fullWidth
                  disabled={readOnly || !hasHardware}
                />

                <Divider sx={{ my: 2 }} />

                <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                  Monitor (solo desktop)
                </Typography>
                <Grid container spacing={2}>
                  <Grid size={12}>
                    <TextField
                      label="Marca monitor"
                      value={formData.monitorBrand || ''}
                      onChange={(e) => setFormData({ ...formData, monitorBrand: e.target.value })}
                      fullWidth
                      disabled={readOnly || !isDesktop}
                    />
                  </Grid>
                  <Grid size={12}>
                    <TextField
                      label="Tamaño"
                      value={formData.monitorSize || ''}
                      onChange={(e) => setFormData({ ...formData, monitorSize: e.target.value })}
                      fullWidth
                      disabled={readOnly || !isDesktop}
                    />
                  </Grid>
                  <Grid size={12}>
                    <TextField
                      label="Serial monitor"
                      value={formData.monitorSerial || ''}
                      onChange={(e) => setFormData({ ...formData, monitorSerial: e.target.value })}
                      fullWidth
                      disabled={readOnly || !isDesktop}
                    />
                  </Grid>
                </Grid>
                </Box>
              </Grid>

              <Grid size={{ xs: 12, md: 12, lg: 4 }}>
                <Box sx={assetSectionSx}>
                <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                  Evidencia y notas
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>Fotografía y observaciones del activo.</Typography>

                {(saving && imageFile) && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="caption" color="text.secondary">
                      Subiendo imagen… {imageUploadPct}%
                    </Typography>
                    <LinearProgress variant="determinate" value={imageUploadPct} sx={{ mt: 0.5, borderRadius: 99 }} />
                  </Box>
                )}

                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                  <Avatar
                    variant="rounded"
                    src={previewImage || undefined}
                    sx={{ width: 96, height: 96, borderRadius: 3, bgcolor: 'action.hover' }}
                  />
                  <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    flexWrap="wrap"
                    sx={{ minWidth: 0, width: { xs: '100%', sm: 'auto' } }}
                  >
                    {!readOnly && (
                      <Button component="label" variant="outlined" startIcon={<PhotoCameraOutlinedIcon />} disabled={saving}>
                        {formData.imageUrl || imageFile ? 'Reemplazar foto' : 'Cargar foto'}
                        <input
                          hidden
                          type="file"
                          accept="image/*,.avif"
                          onChange={(e) => {
                            handleImageChange(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </Button>
                    )}

                    {(formData.imageUrl || previewImage) && (
                      <Tooltip title="Ver foto">
                        <IconButton
                          aria-label="Ver foto"
                          onClick={() => {
                            const url = previewImage || formData.imageUrl;
                            if (url) window.open(url, '_blank', 'noopener,noreferrer');
                          }}
                        >
                          <OpenInNewOutlinedIcon />
                        </IconButton>
                      </Tooltip>
                    )}

                    {!readOnly && (formData.imageUrl || imageFile) && (
                      <Tooltip title="Eliminar foto">
                        <IconButton
                          aria-label="Eliminar foto"
                          color="error"
                          disabled={saving}
                          onClick={() => setDeleteImageOpen(true)}
                        >
                          <DeleteOutlineOutlinedIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Stack>
                </Stack>

                <TextField
                  label="Notas"
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  fullWidth
                  multiline
                  minRows={4}
                  disabled={readOnly}
                  sx={{ mt: 2 }}
                />

                {(editingId && isViewMode) && (
                  <>
                    <Divider sx={{ my: 2 }} />
                    <Typography variant="subtitle2" sx={{ fontWeight: 900, mb: 1 }}>
                      Últimos mantenimientos
                    </Typography>
                    {assetMaintenances.length === 0 ? (
                      <Typography variant="body2" color="text.secondary">No hay registros.</Typography>
                    ) : (
                      <Stack spacing={1}>
                        {assetMaintenances.map(m => (
                          <Card key={m.id} variant="outlined">
                            <CardContent sx={{ p: 1, '&:last-child': { pb: 1 } }}>
                              <Stack direction="row" justifyContent="space-between" alignItems="center">
                                <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{m.scheduledDate}</Typography>
                                <Chip size="small" label={m.type.toUpperCase()} variant="outlined" />
                              </Stack>
                              <Typography variant="body2" sx={{ mt: 0.5 }}>{m.findings || 'Sin hallazgos detallados'}</Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>Costo: ${Number(m.cost || 0).toLocaleString()} · Est: {m.status}</Typography>
                            </CardContent>
                          </Card>
                        ))}
                      </Stack>
                    )}
                  </>
                )}
                </Box>
              </Grid>
            </Grid>

            <Divider sx={{ my: 2 }} />
            <DialogActions sx={{ position: 'sticky', bottom: 0, zIndex: 1, px: 1.5, py: 1, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '12px', boxShadow: 2 }}>
              <Button onClick={closeEditor}>{readOnly ? 'Cerrar' : 'Cancelar'}</Button>
              {!readOnly && (
                <Button type="submit" variant="contained" startIcon={<SaveOutlinedIcon />} disabled={saving}>
                  {editingId ? 'Actualizar' : 'Guardar'}
                </Button>
              )}
            </DialogActions>
          </Box>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkDeleteOpen} onClose={closeBulkDelete} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>Dar de baja activos en bodega</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity="warning">
              Esta acción dará de baja <strong>{bodegaAssetsForSite.length}</strong> activo(s) en bodega de la sede{' '}
              <strong>{selectedSite?.name || 'seleccionada'}</strong>. Se conservarán sus características y fotos históricas.
            </Alert>
            <Typography variant="body2" color="text.secondary">
              Para confirmar, escribe: <strong>{bulkConfirmPhrase}</strong>
            </Typography>
            <TextField
              label="Confirmación"
              value={bulkDeleteConfirm}
              onChange={(e) => setBulkDeleteConfirm(e.target.value)}
              fullWidth
              disabled={bulkDeleting}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeBulkDelete} disabled={bulkDeleting}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleBulkDelete}
            disabled={bulkDeleting || bulkDeleteConfirm.trim().toUpperCase() !== bulkConfirmPhrase}
          >
            Dar de baja
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={resetInventoryOpen} onClose={closeResetInventory} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>Eliminar y reiniciar inventario</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity="error">
              Esta operación es exclusiva para administradores y eliminará todos los activos de{' '}
              <strong>{selectedSite?.name || 'la sede seleccionada'}</strong>, incluyendo sus registros de baja. También eliminará sus fotos y reiniciará el consecutivo. Las actas vinculadas se retirarán del módulo.
            </Alert>
            <Alert severity="info">
              Antes de los cambios se respaldarán los activos y las actas vinculadas. Las actas dejarán de aparecer en el módulo, pero su copia y PDFs quedarán recuperables; las facturas, cotizaciones y actividades generales de la sede se conservarán.
            </Alert>
            <Typography variant="body2" color="text.secondary">
              Activos detectados: <strong>{resetAnalysis?.assetCount ?? siteAssetsForReset.length}</strong>. Las actas vinculadas que se retirarán también se mostrarán abajo; el sistema bloqueará el reinicio si encuentra otras dependencias que requieren revisión.
            </Typography>
            {loadingResetAnalysis && (
              <Alert severity="info" icon={<CircularProgress size={18} />}>
                Consultando actas, mantenimientos, bitácora y registros relacionados…
              </Alert>
            )}
            {resetAnalysisError && (
              <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void loadResetAnalysis()}>Reintentar</Button>}>
                {resetAnalysisError}
              </Alert>
            )}
            {resetAnalysis && !loadingResetAnalysis && (
              <Stack spacing={1.25}>
                <Alert severity={resetAnalysis.blocking.length > 0 ? 'warning' : 'success'}>
                  {resetAnalysis.blocking.length > 0
                    ? 'El reinicio está bloqueado hasta resolver las dependencias mostradas.'
                    : `No hay otras dependencias que bloqueen el reinicio. Se retirarán ${resetAnalysis.actsToRetire.count} acta(s) vinculada(s), con copia recuperable.`}
                </Alert>
                {resetAnalysis.actsToRetire.count > 0 && (
                  <Box sx={{ border: '1px solid', borderColor: 'warning.light', borderRadius: 2, p: 1.25 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 900 }}>
                      Actas que se retirarán y respaldarán: {resetAnalysis.actsToRetire.count}
                    </Typography>
                    <Stack spacing={0.25} sx={{ mt: 0.5 }}>
                      {(resetAnalysis.actsToRetire.items || []).map((item) => (
                        <Typography key={item.id} variant="caption" color="text.secondary">
                          {item.date || 'Sin fecha'} · {item.assetLabel || 'Activo no identificado'} · {item.title}
                        </Typography>
                      ))}
                      {resetAnalysis.actsToRetire.count > (resetAnalysis.actsToRetire.items || []).length && (
                        <Typography variant="caption" color="text.secondary">
                          … y {resetAnalysis.actsToRetire.count - (resetAnalysis.actsToRetire.items || []).length} acta(s) más.
                        </Typography>
                      )}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                      Dejarán de aparecer en Actas. El PDF no se elimina y queda asociado al respaldo del reinicio.
                    </Typography>
                  </Box>
                )}
                {resetAnalysis.blocking.map((group) => (
                  <Box key={group.collection} sx={{ border: '1px solid', borderColor: 'warning.light', borderRadius: 2, p: 1.25 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 900 }}>
                      {group.label}: {group.count}
                    </Typography>
                    <Stack spacing={0.25} sx={{ mt: 0.5 }}>
                      {(group.items || []).map((item) => (
                        <Typography key={item.id} variant="caption" color="text.secondary">
                          {item.date || 'Sin fecha'} · {item.assetLabel || 'Activo no identificado'} · {item.title}
                          {item.isDeleted ? ' · registro eliminado' : ''}
                        </Typography>
                      ))}
                      {group.count > (group.items || []).length && (
                        <Typography variant="caption" color="text.secondary">
                          … y {group.count - (group.items || []).length} registro(s) más.
                        </Typography>
                      )}
                    </Stack>
                  </Box>
                ))}
                {resetAnalysis.preserved.length > 0 && (
                  <Alert severity="info">
                    Se conservarán:{' '}
                    {resetAnalysis.preserved.map((group) => `${group.label}: ${group.count}`).join(' · ')}.
                  </Alert>
                )}
              </Stack>
            )}
            <Typography variant="body2" color="text.secondary">
              Para confirmar, escribe exactamente: <strong>{resetInventoryPhrase}</strong>
            </Typography>
            <TextField
              label="Confirmación"
              value={resetInventoryConfirm}
              onChange={(e) => setResetInventoryConfirm(e.target.value)}
              fullWidth
              disabled={resettingInventory}
              autoFocus
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeResetInventory} disabled={resettingInventory}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleResetInventory}
            disabled={resettingInventory || loadingResetAnalysis || !resetAnalysis || resetAnalysis.blocking.length > 0 || resetInventoryConfirm.trim().toUpperCase() !== resetInventoryPhrase}
          >
            {resettingInventory ? 'Reiniciando…' : 'Eliminar y reiniciar'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={decommissionOpen} onClose={closeDecommission} fullWidth maxWidth="md">
        <DialogTitle sx={{ fontWeight: 900 }}>Dar de baja equipo</DialogTitle>
        <DialogContent>
          {decommissionTarget && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 4 }}>
                  {decommissionTarget.imageUrl ? (
                    <Box
                      component="img"
                      src={decommissionTarget.imageUrl}
                      alt={`Foto de ${decommissionTarget.fixedAssetId}`}
                      sx={{ width: '100%', maxHeight: 210, objectFit: 'contain', borderRadius: 3, bgcolor: 'action.hover' }}
                    />
                  ) : (
                    <Box sx={{ minHeight: 160, display: 'grid', placeItems: 'center', borderRadius: 3, bgcolor: 'action.hover' }}>
                      <PhotoCameraOutlinedIcon color="disabled" sx={{ fontSize: 48 }} />
                    </Box>
                  )}
                </Grid>
                <Grid size={{ xs: 12, sm: 8 }}>
                  <Stack spacing={0.75}>
                    <Typography variant="h6" sx={{ fontWeight: 900 }}>
                      {decommissionTarget.fixedAssetId}
                    </Typography>
                    <Typography variant="body1" sx={{ fontWeight: 700 }}>
                      {decommissionTarget.brand} {decommissionTarget.model}
                    </Typography>
                    <Typography variant="body2">Tipo: {assetTypeName(decommissionTarget.type, assetTypes)}</Typography>
                    <Typography variant="body2">Serial: {decommissionTarget.serial || '—'}</Typography>
                    <Typography variant="body2">
                      Sede: {sites.find((site) => site.id === decommissionTarget.siteId)?.name || 'Sin sede'}
                    </Typography>
                    <Typography variant="body2">
                      Hardware: {[decommissionTarget.processor, decommissionTarget.ram, decommissionTarget.storage].filter(Boolean).join(' · ') || '—'}
                    </Typography>
                    {decommissionTarget.currentAssignment && (
                      <Chip
                        size="small"
                        color="warning"
                        variant="outlined"
                        label={`Asignado a ${decommissionTarget.currentAssignment.assignedToName}`}
                        sx={{ width: 'fit-content', mt: 0.5 }}
                      />
                    )}
                  </Stack>
                </Grid>
              </Grid>

              <Alert severity="warning">
                Al confirmar, el equipo desaparecerá de la vista <strong>En inventario</strong>, conservará su sede y foto, y se retirará cualquier asignación actual.
              </Alert>

              <TextField
                label="Motivo de baja"
                value={decommissionReason}
                onChange={(e) => setDecommissionReason(e.target.value)}
                required
                fullWidth
                multiline
                minRows={3}
                disabled={decommissionSaving}
                placeholder="Ejemplo: equipo obsoleto, daño irreparable, reemplazo tecnológico..."
                helperText="Este motivo quedará asociado al historial del equipo."
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDecommission} disabled={decommissionSaving}>Cancelar</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDecommission}
            disabled={decommissionSaving || decommissionReason.trim().length < 5}
            startIcon={<BlockOutlinedIcon />}
          >
            Confirmar baja
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={assignOpen} onClose={() => setAssignOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>Asignar activo</DialogTitle>
        <DialogContent>
          {assignAsset && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {assignAsset.brand} {assignAsset.model} ({assignAsset.fixedAssetId})
            </Alert>
          )}
	          <Box component="form" onSubmit={handleAssignment}>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Nombre completo"
                value={assignmentData.name}
                onChange={(e) => setAssignmentData({ ...assignmentData, name: e.target.value })}
                required
                fullWidth
              />
              <TextField
                label="Cargo"
                value={assignmentData.position}
                onChange={(e) => setAssignmentData({ ...assignmentData, position: e.target.value })}
                required
                fullWidth
              />
              <TextField
                label="Responsable"
                value={assignmentData.responsible}
                onChange={(e) => setAssignmentData({ ...assignmentData, responsible: e.target.value })}
                required
                fullWidth
              />
            </Stack>

            <DialogActions sx={{ px: 0, mt: 2 }}>
              <Button onClick={() => setAssignOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="contained" startIcon={<PersonAddAltOutlinedIcon />}>
                Confirmar
              </Button>
            </DialogActions>
          </Box>
        </DialogContent>
      </Dialog>

      <Dialog open={returnOpen} onClose={() => setReturnOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>Retornar a bodega</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            ¿Confirmas retornar este activo a bodega?
          </Typography>
          {returnAsset && (
            <Typography variant="subtitle2" sx={{ fontWeight: 900, mt: 1 }}>
              {returnAsset.fixedAssetId} · {returnAsset.brand} {returnAsset.model}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReturnOpen(false)}>Cancelar</Button>
          <Button variant="contained" color="warning" onClick={handleReturn} startIcon={<KeyboardReturnOutlinedIcon />}>
            Retornar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deleteImageOpen} onClose={() => setDeleteImageOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>Eliminar foto</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            ¿Confirmas eliminar la foto del activo?
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteImageOpen(false)}>Cancelar</Button>
          <Button variant="contained" color="error" onClick={handleDeleteImage} disabled={!canWrite || saving}>
            Eliminar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={moveSiteOpen} onClose={() => setMoveSiteOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>Cambiar sede</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            Cambiar la sede genera un nuevo consecutivo (código de activo fijo) para la sede destino. El código anterior se conserva como historial.
          </Alert>
          <FormControl fullWidth>
            <InputLabel id="move-site-label">Nueva sede</InputLabel>
            <Select
              labelId="move-site-label"
              label="Nueva sede"
              value={moveSiteId}
              onChange={(e) => setMoveSiteId(String(e.target.value))}
              disabled={movingSite}
            >
              {sortedFilterSites.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.name} ({s.prefix})
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
            Actual: {String(formData.siteId || '—')} · Código: {String((formData as any).fixedAssetId || '—')}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMoveSiteOpen(false)} disabled={movingSite}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={handleConfirmMoveSite} disabled={movingSite}>
            Confirmar
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ open: false, message: '', severity: 'warning' })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={snackbar.severity}
          onClose={() => setSnackbar({ open: false, message: '', severity: 'warning' })}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Stack>
  );
};

export default Assets;
