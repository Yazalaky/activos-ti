import { deleteField } from 'firebase/firestore';
import type { Activity } from '../types';

// Una selección vacía significa desvincular, no conservar el activo previo.
export const activityUpdateData = (data: Partial<Activity>) => ({
  ...data,
  ...(data.assetId === '' ? { assetId: deleteField() } : {}),
});
