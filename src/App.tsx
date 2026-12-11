/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  OperationType,
} from './firebase';
import type {
  AuditLog,
  Bill,
  CompanySettings,
  Driver,
  DriverPayment,
  ErpUser,
  ExpiryAlertScope,
  ExpiryNotificationRecord,
  ExpiryRecipientRole,
  ImportBatch,
  ImportedSheetRow,
  LorryReceipt,
  MaintenanceRecord,
  NavSection,
  NotificationPreference,
  Party,
  PartyPayment,
  PendingContainerPhoto,
  Trip,
  TripContainerPhoto,
  UserPermissions,
  Vehicle,
} from './types/erp';
import {
  buildFirestoreContainerPhotoFields,
  buildPendingContainerPhotoRecord,
  type ContainerPhotoTripMetadata,
  type PreparedContainerPhoto,
} from './utils/containerPhotoHelpers';
import {
  getPendingContainerPhotos,
  removePendingContainerPhoto,
  savePendingContainerPhoto,
  syncPendingContainerPhotos,
} from './utils/containerPhotoOfflineQueue';
import { recordAuditLog } from './utils/auditLogger';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LayoutShell } from './components/LayoutShell';
import { MobileAppShell } from './components/MobileAppShell';
import {
  applyAndroidStatusBarTheme,
  shouldUseAndroidMobileShell,
} from './utils/capacitorPlatform';
import {
  formatAnonymousAuthError,
  signInSilentlyAnonymously,
} from './utils/anonymousAuth';
import { DashboardView } from './components/DashboardView';
import { VehiclesView } from './components/VehiclesView';
import { ExpiryNotificationsView } from './components/ExpiryNotificationsView';
import { PartiesView } from './components/PartiesView';
import { DriversView } from './components/DriversView';
import { ExpensesView } from './components/ExpensesView';
import { BillingView } from './components/BillingView';
import { LorryReceiptsView } from './components/LorryReceiptsView';
import { ReportsView } from './components/ReportsView';
import { SecurityBackupView } from './components/SecurityBackupView';
import { TripEntryView } from './components/TripEntryView';
import { TripHistoryView } from './components/TripHistoryView';
import { ExcelImportView } from './components/ExcelImportView';
import { RouteMapView } from './components/RouteMapView';
import { ErpAssistantView } from './components/ErpAssistantView';
import {
  loadChecklistCompletion,
  Phase1ChecklistDrawer,
} from './components/Phase1ChecklistDrawer';

function ErpAppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authRetrying, setAuthRetrying] = useState(false);
  const [firestoreAccessError, setFirestoreAccessError] = useState<string | null>(null);
  const authAttemptRef = useRef<Promise<void> | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [preselectedPartyId, setPreselectedPartyId] = useState<string | null>(null);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checklistCompletedCount, setChecklistCompletedCount] = useState(0);
  const [useMobileShell, setUseMobileShell] = useState<boolean>(() =>
    shouldUseAndroidMobileShell()
  );

  useEffect(() => {
    applyAndroidStatusBarTheme();
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const syncMode = () => setUseMobileShell(shouldUseAndroidMobileShell());
    syncMode();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncMode);
      return () => mq.removeEventListener('change', syncMode);
    }
    mq.addListener(syncMode);
    return () => mq.removeListener(syncMode);
  }, []);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [partyPayments, setPartyPayments] = useState<PartyPayment[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tripContainerPhotos, setTripContainerPhotos] = useState<TripContainerPhoto[]>([]);
  const [pendingContainerPhotos, setPendingContainerPhotos] = useState<PendingContainerPhoto[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncingPhotos, setSyncingPhotos] = useState(false);
  const syncInFlightRef = useRef(false);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverPayments, setDriverPayments] = useState<DriverPayment[]>([]);
  const [maintenanceRecords, setMaintenanceRecords] = useState<MaintenanceRecord[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [lorryReceipts, setLorryReceipts] = useState<LorryReceipt[]>([]);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [erpUsers, setErpUsers] = useState<ErpUser[]>([]);
  const [notificationPreferences, setNotificationPreferences] = useState<
    NotificationPreference[]
  >([]);
  const [expiryNotifications, setExpiryNotifications] = useState<ExpiryNotificationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [importBatches, setImportBatches] = useState<ImportBatch[]>([]);
  const [importedSheetRows, setImportedSheetRows] = useState<ImportedSheetRow[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const isSuperAdmin = Boolean(
    user && user.emailVerified && user.email === BOOTSTRAP_ADMIN_EMAIL
  );

  const startAnonymousSignIn = useCallback(async () => {
    if (authAttemptRef.current) {
      return authAttemptRef.current;
    }
    setAuthRetrying(true);
    setAuthError(null);

    const attempt = (async () => {
      try {
        await signInSilentlyAnonymously(auth);
      } catch (err: unknown) {
        console.error('Firebase Anonymous Authentication error:', err);
        setAuthError(formatAnonymousAuthError(err));
        setAuthReady(true);
      } finally {
        authAttemptRef.current = null;
        setAuthRetrying(false);
      }
    })();

    authAttemptRef.current = attempt;
    return attempt;
  }, []);

  // 1. Silent Firebase Anonymous Authentication on Startup
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      if (firebaseUser) {
        setUser(firebaseUser);
        setAuthError(null);
        setAuthReady(true);
        return;
      }
      setUser(null);
      void startAnonymousSignIn();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [startAnonymousSignIn]);

  useEffect(() => {
    if (!user?.uid) {
      setChecklistCompletedCount(0);
      return;
    }
    const saved = loadChecklistCompletion(user.uid);
    setChecklistCompletedCount(Object.values(saved).filter(Boolean).length);
  }, [user?.uid]);

  // 2. Real-time Firestore Listeners (no where+orderBy compound queries; sorted client-side)
  useEffect(() => {
    if (!authReady || !user) {
      setVehicles([]);
      setParties([]);
      setPartyPayments([]);
      setTrips([]);
      setTripContainerPhotos([]);
      setPendingContainerPhotos([]);
      setDrivers([]);
      setDriverPayments([]);
      setMaintenanceRecords([]);
      setBills([]);
      setLorryReceipts([]);
      setCompanySettings(null);
      setErpUsers([]);
      setNotificationPreferences([]);
      setExpiryNotifications([]);
      setAuditLogs([]);
      setImportBatches([]);
      setImportedSheetRows([]);
      setFirestoreAccessError(null);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    setFirestoreAccessError(null);
    const readyFlags = {
      vehicles: false,
      parties: false,
      partyPayments: false,
      trips: false,
      tripContainerPhotos: false,
      drivers: false,
      driverPayments: false,
      maintenanceRecords: false,
      bills: false,
      lorryReceipts: false,
      companySettings: false,
      erpUsers: false,
      notificationPreferences: false,
      expiryNotifications: false,
      auditLogs: false,
      batches: false,
      rows: false,
    };

    const checkReady = () => {
      if (Object.values(readyFlags).every(Boolean)) {
        setDataLoading(false);
      }
    };

    const handleListenerError = (
      err: unknown,
      collectionPath: string,
      flagKey: keyof typeof readyFlags
    ) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        'Firestore listener error:',
        JSON.stringify({
          operationType: OperationType.LIST,
          path: collectionPath,
          code,
          error: message,
          uid: user.uid,
          isAnonymous: user.isAnonymous,
        })
      );
      if (code === 'permission-denied' || message.toLowerCase().includes('insufficient permissions')) {
        setFirestoreAccessError(
          'Anonymous session connected, but current Firestore security rules require a verified email account (email_verified == true). Update and deploy your Firestore rules if you want anonymous sessions to access data.'
        );
      } else {
        setFirestoreAccessError(`Unable to sync ${collectionPath}: ${message}`);
      }
      readyFlags[flagKey] = true;
      checkReady();
    };

    const scopedQuery = (colName: string) =>
      isSuperAdmin
        ? query(collection(db, colName))
        : query(collection(db, colName), where('ownerId', '==', user.uid));

    const getMillis = (ts: { toMillis?: () => number } | null | undefined): number =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();

    const unsubVehicles = onSnapshot(
      scopedQuery('vehicles'),
      (snap) => {
        setVehicles(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Vehicle, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.vehicles = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'vehicles', 'vehicles')
    );

    const unsubParties = onSnapshot(
      scopedQuery('parties'),
      (snap) => {
        setParties(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Party, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.parties = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'parties', 'parties')
    );

    const unsubPartyPayments = onSnapshot(
      scopedQuery('partyPayments'),
      (snap) => {
        setPartyPayments(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PartyPayment, 'id'>) }))
            .sort((a, b) => {
              const dateCmp = b.paymentDate.localeCompare(a.paymentDate);
              if (dateCmp !== 0) return dateCmp;
              return getMillis(b.createdAt) - getMillis(a.createdAt);
            })
        );
        readyFlags.partyPayments = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'partyPayments', 'partyPayments')
    );

    const unsubTrips = onSnapshot(
      scopedQuery('trips'),
      (snap) => {
        setTrips(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Trip, 'id'>) }))
            .sort((a, b) => {
              const dateCmp = b.tripDate.localeCompare(a.tripDate);
              if (dateCmp !== 0) return dateCmp;
              return getMillis(b.createdAt) - getMillis(a.createdAt);
            })
        );
        readyFlags.trips = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'trips', 'trips')
    );

    const unsubTripContainerPhotos = onSnapshot(
      scopedQuery('tripContainerPhotos'),
      (snap) => {
        setTripContainerPhotos(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TripContainerPhoto, 'id'>) }))
            .sort((a, b) => getMillis(b.updatedAt) - getMillis(a.updatedAt))
        );
        readyFlags.tripContainerPhotos = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'tripContainerPhotos', 'tripContainerPhotos')
    );

    const unsubDrivers = onSnapshot(
      scopedQuery('drivers'),
      (snap) => {
        setDrivers(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Driver, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.drivers = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'drivers', 'drivers')
    );

    const unsubDriverPayments = onSnapshot(
      scopedQuery('driverPayments'),
      (snap) => {
        setDriverPayments(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<DriverPayment, 'id'>) }))
            .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))
        );
        readyFlags.driverPayments = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'driverPayments', 'driverPayments')
    );

    const unsubMaintenance = onSnapshot(
      scopedQuery('maintenanceRecords'),
      (snap) => {
        setMaintenanceRecords(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceRecord, 'id'>) }))
            .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate))
        );
        readyFlags.maintenanceRecords = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'maintenanceRecords', 'maintenanceRecords')
    );

    const unsubBills = onSnapshot(
      scopedQuery('bills'),
      (snap) => {
        setBills(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Bill, 'id'>) }))
            .sort((a, b) => b.billDate.localeCompare(a.billDate))
        );
        readyFlags.bills = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'bills', 'bills')
    );

    const unsubLorryReceipts = onSnapshot(
      scopedQuery('lorryReceipts'),
      (snap) => {
        setLorryReceipts(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<LorryReceipt, 'id'>) }))
            .sort((a, b) => {
              const dateCmp = b.lrDate.localeCompare(a.lrDate);
              if (dateCmp !== 0) return dateCmp;
              return getMillis(b.createdAt) - getMillis(a.createdAt);
            })
        );
        readyFlags.lorryReceipts = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'lorryReceipts', 'lorryReceipts')
    );

    const unsubSettings = onSnapshot(
      scopedQuery('companySettings'),
      (snap) => {
        const first = snap.docs[0];
        setCompanySettings(
          first ? { id: first.id, ...(first.data() as Omit<CompanySettings, 'id'>) } : null
        );
        readyFlags.companySettings = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'companySettings', 'companySettings')
    );

    let unsubErpUsers = () => {};
    if (isSuperAdmin || user.email) {
      const erpUsersQuery = isSuperAdmin
        ? query(collection(db, 'erpUsers'))
        : query(collection(db, 'erpUsers'), where('email', '==', user.email || ''));
      unsubErpUsers = onSnapshot(
        erpUsersQuery,
        (snap) => {
          setErpUsers(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ErpUser, 'id'>) }))
              .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
          );
          readyFlags.erpUsers = true;
          checkReady();
        },
        (err) => handleListenerError(err, 'erpUsers', 'erpUsers')
      );
    } else {
      setErpUsers([]);
      readyFlags.erpUsers = true;
      checkReady();
    }

    const unsubNotificationPrefs = onSnapshot(
      scopedQuery('notificationPreferences'),
      (snap) => {
        setNotificationPreferences(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationPreference, 'id'>),
          }))
        );
        readyFlags.notificationPreferences = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'notificationPreferences', 'notificationPreferences')
    );

    let unsubExpiryNotifications = () => {};
    if (isSuperAdmin) {
      unsubExpiryNotifications = onSnapshot(
        query(collection(db, 'expiryNotifications')),
        (snap) => {
          setExpiryNotifications(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ExpiryNotificationRecord, 'id'>) }))
              .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
          );
          readyFlags.expiryNotifications = true;
          checkReady();
        },
        (err) => handleListenerError(err, 'expiryNotifications', 'expiryNotifications')
      );
    } else {
      let ownRows: ExpiryNotificationRecord[] = [];
      let emailRows: ExpiryNotificationRecord[] = [];
      let ownReady = false;
      let emailReady = !user.email;

      const syncMerged = () => {
        const merged = new Map<string, ExpiryNotificationRecord>();
        ownRows.forEach((r) => merged.set(r.id, r));
        emailRows.forEach((r) => merged.set(r.id, r));
        setExpiryNotifications(
          Array.from(merged.values()).sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        if (ownReady && emailReady) {
          readyFlags.expiryNotifications = true;
          checkReady();
        }
      };

      const unsubOwnNotifs = onSnapshot(
        query(collection(db, 'expiryNotifications'), where('ownerId', '==', user.uid)),
        (snap) => {
          ownRows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExpiryNotificationRecord, 'id'>),
          }));
          ownReady = true;
          syncMerged();
        },
        (err) => handleListenerError(err, 'expiryNotifications', 'expiryNotifications')
      );

      let unsubRecipientNotifs = () => {};
      if (user.email) {
        unsubRecipientNotifs = onSnapshot(
          query(
            collection(db, 'expiryNotifications'),
            where('recipientEmail', '==', user.email)
          ),
          (snap) => {
            emailRows = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ExpiryNotificationRecord, 'id'>),
            }));
            emailReady = true;
            syncMerged();
          },
          (err) => handleListenerError(err, 'expiryNotifications', 'expiryNotifications')
        );
      }

      unsubExpiryNotifications = () => {
        unsubOwnNotifs();
        unsubRecipientNotifs();
      };
    }

    const unsubAuditLogs = onSnapshot(
      scopedQuery('auditLogs'),
      (snap) => {
        setAuditLogs(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.auditLogs = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'auditLogs', 'auditLogs')
    );

    const unsubBatches = onSnapshot(
      scopedQuery('importBatches'),
      (snap) => {
        setImportBatches(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ImportBatch, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.batches = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'importBatches', 'batches')
    );

    const unsubRows = onSnapshot(
      scopedQuery('importedSheetRows'),
      (snap) => {
        setImportedSheetRows(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ImportedSheetRow, 'id'>) }))
            .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt))
        );
        readyFlags.rows = true;
        checkReady();
      },
      (err) => handleListenerError(err, 'importedSheetRows', 'rows')
    );

    return () => {
      unsubVehicles();
      unsubParties();
      unsubPartyPayments();
      unsubTrips();
      unsubTripContainerPhotos();
      unsubDrivers();
      unsubDriverPayments();
      unsubMaintenance();
      unsubBills();
      unsubLorryReceipts();
      unsubSettings();
      unsubErpUsers();
      unsubNotificationPrefs();
      unsubExpiryNotifications();
      unsubAuditLogs();
      unsubBatches();
      unsubRows();
    };
  }, [authReady, user, isSuperAdmin]);

  const userPermissions: UserPermissions = useMemo(() => {
    if (isSuperAdmin) {
      return {
        role: 'admin',
        recipientRole: 'admin',
        expiryAlertScope: 'all',
        assignedVehicleIds: [],
        assignedDriverId: '',
        isAdmin: true,
        isSuspended: false,
        canEditTrips: true,
        canDeleteRecords: true,
        canManageBilling: true,
        canImportExcel: true,
        canExportData: true,
        canManageMasters: true,
      };
    }

    if (user?.isAnonymous) {
      return {
        role: 'employee',
        recipientRole: 'office_staff',
        expiryAlertScope: 'all',
        assignedVehicleIds: [],
        assignedDriverId: '',
        isAdmin: false,
        isSuspended: false,
        canEditTrips: true,
        canDeleteRecords: false,
        canManageBilling: true,
        canImportExcel: true,
        canExportData: true,
        canManageMasters: true,
      };
    }

    const emailLower = (user?.email || '').toLowerCase();
    const matched = erpUsers.find((u) => u.email.toLowerCase() === emailLower);
    if (matched) {
      const isUserAdmin = matched.role === 'admin';
      const recipientRole: ExpiryRecipientRole = isUserAdmin
        ? 'admin'
        : matched.recipientRole || 'office_staff';
      const expiryAlertScope: ExpiryAlertScope = isUserAdmin
        ? 'all'
        : recipientRole === 'driver'
        ? 'assigned'
        : matched.expiryAlertScope || 'assigned';
      return {
        role: matched.role,
        recipientRole,
        expiryAlertScope,
        assignedVehicleIds: Array.isArray(matched.assignedVehicleIds)
          ? matched.assignedVehicleIds
          : [],
        assignedDriverId: matched.assignedDriverId || '',
        isAdmin: isUserAdmin,
        isSuspended: matched.status === 'Suspended',
        canEditTrips: isUserAdmin || matched.canEditTrips,
        canDeleteRecords: isUserAdmin,
        canManageBilling: isUserAdmin || matched.canManageBilling,
        canImportExcel: isUserAdmin || matched.canImportExcel,
        canExportData: isUserAdmin || matched.canExportData,
        canManageMasters: isUserAdmin || matched.canManageMasters,
      };
    }

    // Fail-closed fallback for unauthorized non-anonymous accounts
    return {
      role: 'employee',
      recipientRole: 'office_staff',
      expiryAlertScope: 'none',
      assignedVehicleIds: [],
      assignedDriverId: '',
      isAdmin: false,
      isSuspended: false,
      canEditTrips: false,
      canDeleteRecords: false,
      canManageBilling: false,
      canImportExcel: false,
      canExportData: false,
      canManageMasters: false,
    };
  }, [isSuperAdmin, erpUsers, user?.email, user?.isAnonymous]);

  // 3. Offline Container Photo Queue & Automatic Sync Controller
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshPendingContainerPhotos = useCallback(async () => {
    if (!user?.uid) {
      setPendingContainerPhotos([]);
      return;
    }
    const items = await getPendingContainerPhotos(user.uid);
    setPendingContainerPhotos(items);
  }, [user?.uid]);

  useEffect(() => {
    void refreshPendingContainerPhotos();
  }, [refreshPendingContainerPhotos]);

  const uploadSinglePendingPhotoToFirestore = useCallback(
    async (pending: PendingContainerPhoto) => {
      const fields = buildFirestoreContainerPhotoFields(pending);
      const photoRef = doc(db, 'tripContainerPhotos', pending.tripId);
      const existingSnap = await getDoc(photoRef);

      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        await updateDoc(photoRef, {
          ...fields,
          ownerId: existingData.ownerId || fields.ownerId,
          createdAt: existingData.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(photoRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await recordAuditLog({
        ownerId: user?.uid || pending.ownerId,
        actorRole: userPermissions.role,
        action: existingSnap.exists() ? 'UPDATE' : 'CREATE',
        module: 'Container Photos',
        recordId: pending.tripId,
        summary: `${existingSnap.exists() ? 'Replaced' : 'Uploaded'} rear container doors photo for Trip ${pending.tripNumber} (LR ${pending.lrNumber}, Vehicle ${pending.vehicleNumber}, Container ${pending.containerNumber || 'N/A'}) via ${pending.captureSource}`,
      });
    },
    [user?.uid, userPermissions.role]
  );

  const handleSyncPendingPhotos = useCallback(async () => {
    if (!user?.uid || syncInFlightRef.current) return;
    const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : isOnline;
    if (!onlineNow) return;

    syncInFlightRef.current = true;
    setSyncingPhotos(true);
    try {
      await syncPendingContainerPhotos({
        ownerId: user.uid,
        isOnline: onlineNow,
        uploadFn: uploadSinglePendingPhotoToFirestore,
      });
      await refreshPendingContainerPhotos();
    } finally {
      syncInFlightRef.current = false;
      setSyncingPhotos(false);
    }
  }, [
    user?.uid,
    isOnline,
    uploadSinglePendingPhotoToFirestore,
    refreshPendingContainerPhotos,
  ]);

  // Automatically flush offline queue whenever connectivity returns or on startup while online
  useEffect(() => {
    if (isOnline && user?.uid && pendingContainerPhotos.length > 0) {
      void handleSyncPendingPhotos();
    }
  }, [isOnline, user?.uid, pendingContainerPhotos.length, handleSyncPendingPhotos]);

  const handleUploadContainerPhoto = useCallback(
    async (
      prepared: PreparedContainerPhoto,
      metadata: ContainerPhotoTripMetadata
    ): Promise<{ syncedImmediately: boolean }> => {
      if (!user?.uid) {
        throw new Error('ERP session is initializing. Please wait a moment and try again.');
      }

      const pendingRecord = buildPendingContainerPhotoRecord({
        prepared,
        metadata,
        uploader: {
          uid: user.uid,
          displayName: user.displayName || user.email || 'ERP Operator',
          email: user.email || '',
          role: userPermissions.role,
          ownerId: user.uid,
        },
      });

      // Always save safely to offline queue FIRST before attempting network upload
      await savePendingContainerPhoto(pendingRecord);
      await refreshPendingContainerPhotos();

      const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : isOnline;
      if (!onlineNow) {
        return { syncedImmediately: false };
      }

      const result = await syncPendingContainerPhotos({
        ownerId: user.uid,
        isOnline: true,
        uploadFn: uploadSinglePendingPhotoToFirestore,
      });
      await refreshPendingContainerPhotos();
      return { syncedImmediately: result.uploadedTripIds.includes(metadata.tripId) };
    },
    [
      user,
      userPermissions.role,
      isOnline,
      refreshPendingContainerPhotos,
      uploadSinglePendingPhotoToFirestore,
    ]
  );

  const handleDiscardPendingPhoto = useCallback(
    async (tripId: string) => {
      if (!userPermissions.isAdmin) {
        throw new Error('Only authorized Admin users can delete container photos.');
      }
      await removePendingContainerPhoto(tripId);
      await refreshPendingContainerPhotos();
    },
    [userPermissions.isAdmin, refreshPendingContainerPhotos]
  );

  const handleDeleteContainerPhoto = useCallback(
    async (photo: TripContainerPhoto) => {
      if (!user?.uid || !userPermissions.isAdmin) {
        throw new Error('Only authorized Admin users can delete container photos.');
      }
      await deleteDoc(doc(db, 'tripContainerPhotos', photo.tripId));
      await removePendingContainerPhoto(photo.tripId);
      await refreshPendingContainerPhotos();
      await recordAuditLog({
        ownerId: user.uid,
        actorRole: userPermissions.role,
        action: 'DELETE',
        module: 'Container Photos',
        recordId: photo.tripId,
        summary: `Admin deleted rear container doors photo for Trip ${photo.tripNumber} (LR ${photo.lrNumber}, Container ${photo.containerNumber || 'N/A'})`,
      });
    },
    [user?.uid, userPermissions.isAdmin, userPermissions.role, refreshPendingContainerPhotos]
  );

  const handleNavigate = (section: NavSection) => {
    if (section !== 'trip-entry') {
      setEditingTrip(null);
    }
    setActiveSection(section);
  };

  const handleOpenNewTrip = () => {
    setEditingTrip(null);
    setActiveSection('trip-entry');
  };

  const handleEditTrip = (trip: Trip) => {
    setEditingTrip(trip);
    setActiveSection('trip-entry');
  };

  const handleGenerateBillForParty = (partyId: string) => {
    setPreselectedPartyId(partyId);
    setActiveSection('billing');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0b111c] flex items-center justify-center p-6">
        <div className="text-center space-y-2.5">
          <div className="h-1 w-12 bg-orange-600 mx-auto" aria-hidden="true" />
          <div className="font-display text-2xl font-bold tracking-wider uppercase text-white">
            BAPASITARAM ENTERPRISE
          </div>
          <div className="font-mono text-xs text-slate-400">Connecting ERP session...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0b111c] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#111827] border border-slate-700 rounded-xl p-7 space-y-5">
          <div className="space-y-2">
            <div className="h-1 w-12 bg-orange-600" aria-hidden="true" />
            <div className="flex items-center gap-2.5 text-white">
              <ShieldAlert className="w-5 h-5 text-orange-500 shrink-0" />
              <h1 className="font-display text-2xl font-bold uppercase tracking-wide">
                ERP Authentication Error
              </h1>
            </div>
            <p className="text-xs font-mono text-slate-400 uppercase tracking-wider">
              BAPASITARAM ENTERPRISE — Transport Management ERP
            </p>
          </div>

          <div
            role="alert"
            className="p-4 rounded-lg bg-red-950/50 border border-red-800/70 text-sm text-red-100 leading-relaxed"
          >
            {authError ||
              'Unable to start an anonymous Firebase session. Check your connection and Firebase Authentication settings.'}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={authRetrying}
              onClick={() => void startAnonymousSignIn()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-orange-600 hover:bg-orange-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${authRetrying ? 'animate-spin' : ''}`} />
              <span>{authRetrying ? 'Reconnecting...' : 'Retry Connection'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (userPermissions.isSuspended) {
    return (
      <div className="min-h-screen bg-[#0b111c] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#111827] border border-slate-700 rounded-lg p-7 text-center space-y-4">
          <div className="h-1 w-12 bg-orange-600 mx-auto" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold uppercase tracking-wide text-white">
            ERP Access Suspended
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            Access for this session is currently suspended by the BAPASITARAM ENTERPRISE administrator.
          </p>
        </div>
      </div>
    );
  }

  const moduleContent = (
    <>
      {firestoreAccessError && (
        <div
          role="alert"
          className="mb-4 p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3 no-print"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed flex-1">
            <span className="font-semibold">Firestore Access Notice: </span>
            {firestoreAccessError}
          </div>
          <button
            type="button"
            onClick={() => setFirestoreAccessError(null)}
            className="text-xs font-semibold text-amber-900 hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeSection === 'dashboard' && (
        <DashboardView
          userId={user.uid}
          userEmail={user.email || ''}
          userDisplayName={user.displayName || ''}
          permissions={userPermissions}
          vehicles={vehicles}
          parties={parties}
          partyPayments={partyPayments}
          trips={trips}
          lorryReceipts={lorryReceipts}
          drivers={drivers}
          driverPayments={driverPayments}
          maintenanceRecords={maintenanceRecords}
          bills={bills}
          erpUsers={erpUsers}
          notificationPreferences={notificationPreferences}
          expiryNotifications={expiryNotifications}
          companySettings={companySettings}
          loading={dataLoading}
          onNavigate={handleNavigate}
          onOpenNewTrip={handleOpenNewTrip}
        />
      )}

      {activeSection === 'vehicles' && (
        <VehiclesView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          vehicles={vehicles}
          trips={trips}
          maintenanceRecords={maintenanceRecords}
          driverPayments={driverPayments}
          loading={dataLoading}
        />
      )}

      {activeSection === 'expiry-alerts' && (
        <ExpiryNotificationsView
          userId={user.uid}
          userEmail={user.email || ''}
          userDisplayName={user.displayName || ''}
          actorRole={userPermissions.role}
          isSuperAdmin={isSuperAdmin}
          permissions={userPermissions}
          vehicles={vehicles}
          drivers={drivers}
          erpUsers={erpUsers}
          notificationPreferences={notificationPreferences}
          expiryNotifications={expiryNotifications}
          companySettings={companySettings}
          loading={dataLoading}
          onNavigate={handleNavigate}
        />
      )}

      {activeSection === 'parties' && (
        <PartiesView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          parties={parties}
          partyPayments={partyPayments}
          trips={trips}
          bills={bills}
          companySettings={companySettings}
          loading={dataLoading}
          onGenerateBillForParty={handleGenerateBillForParty}
        />
      )}

      {activeSection === 'drivers' && (
        <DriversView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          drivers={drivers}
          driverPayments={driverPayments}
          vehicles={vehicles}
          trips={trips}
          loading={dataLoading}
        />
      )}

      {activeSection === 'expenses' && (
        <ExpensesView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          companySettings={companySettings}
          vehicles={vehicles}
          trips={trips}
          maintenanceRecords={maintenanceRecords}
          driverPayments={driverPayments}
          loading={dataLoading}
        />
      )}

      {activeSection === 'lorry-receipts' && (
        <LorryReceiptsView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          lorryReceipts={lorryReceipts}
          vehicles={vehicles}
          parties={parties}
          trips={trips}
          drivers={drivers}
          companySettings={companySettings}
          loading={dataLoading}
        />
      )}

      {activeSection === 'billing' && (
        <BillingView
          userId={user.uid}
          actorRole={userPermissions.role}
          permissions={userPermissions}
          parties={parties}
          trips={trips}
          bills={bills}
          companySettings={companySettings}
          preselectedPartyId={preselectedPartyId}
          onClearPreselectedParty={() => setPreselectedPartyId(null)}
          loading={dataLoading}
        />
      )}

      {activeSection === 'reports' && (
        <ReportsView
          permissions={userPermissions}
          vehicles={vehicles}
          parties={parties}
          trips={trips}
          drivers={drivers}
          driverPayments={driverPayments}
          maintenanceRecords={maintenanceRecords}
        />
      )}

      {activeSection === 'route-map' && (
        <RouteMapView trips={trips} companySettings={companySettings} />
      )}

      {activeSection === 'ai-assistant' && (
        <ErpAssistantView
          user={user}
          vehicles={vehicles}
          parties={parties}
          partyPayments={partyPayments}
          trips={trips}
          drivers={drivers}
          bills={bills}
          companySettings={companySettings}
        />
      )}

      {activeSection === 'trip-entry' && (
        <TripEntryView
          userId={user.uid}
          actorRole={userPermissions.role}
          isSuperAdmin={isSuperAdmin}
          permissions={userPermissions}
          companySettings={companySettings}
          vehicles={vehicles}
          parties={parties}
          tripContainerPhotos={tripContainerPhotos}
          pendingContainerPhotos={pendingContainerPhotos}
          isOnline={isOnline}
          syncingPhotos={syncingPhotos}
          editingTrip={editingTrip}
          onUploadContainerPhoto={handleUploadContainerPhoto}
          onDeleteContainerPhoto={handleDeleteContainerPhoto}
          onDiscardPendingPhoto={handleDiscardPendingPhoto}
          onSyncPendingPhotos={handleSyncPendingPhotos}
          onCancelEdit={() => setEditingTrip(null)}
          onSuccessNavigate={handleNavigate}
        />
      )}

      {activeSection === 'trip-history' && (
        <TripHistoryView
          userId={user.uid}
          permissions={userPermissions}
          trips={trips}
          tripContainerPhotos={tripContainerPhotos}
          pendingContainerPhotos={pendingContainerPhotos}
          isOnline={isOnline}
          syncingPhotos={syncingPhotos}
          loading={dataLoading}
          onUploadContainerPhoto={handleUploadContainerPhoto}
          onDeleteContainerPhoto={handleDeleteContainerPhoto}
          onDiscardPendingPhoto={handleDiscardPendingPhoto}
          onSyncPendingPhotos={handleSyncPendingPhotos}
          onNewTrip={handleOpenNewTrip}
          onEditTrip={handleEditTrip}
        />
      )}

      {activeSection === 'excel-import' && (
        <ExcelImportView
          userId={user.uid}
          actorRole={userPermissions.role}
          isSuperAdmin={isSuperAdmin}
          permissions={userPermissions}
          vehicles={vehicles}
          parties={parties}
          trips={trips}
          importBatches={importBatches}
          importedSheetRows={importedSheetRows}
          loading={dataLoading}
        />
      )}

      {activeSection === 'security' && (
        <SecurityBackupView
          userId={user.uid}
          userEmail={user.email || ''}
          isSuperAdmin={isSuperAdmin}
          permissions={userPermissions}
          erpUsers={erpUsers}
          auditLogs={auditLogs}
          vehicles={vehicles}
          parties={parties}
          partyPayments={partyPayments}
          trips={trips}
          drivers={drivers}
          driverPayments={driverPayments}
          maintenanceRecords={maintenanceRecords}
          bills={bills}
          importedSheetRows={importedSheetRows}
          companySettings={companySettings}
        />
      )}

      <Phase1ChecklistDrawer
        open={checklistOpen}
        userId={user.uid}
        companySettings={companySettings}
        vehicleCount={vehicles.length}
        partyCount={parties.length}
        billCount={bills.length}
        onClose={() => setChecklistOpen(false)}
        onNavigate={handleNavigate}
        onProgressChange={setChecklistCompletedCount}
      />
    </>
  );

  if (useMobileShell) {
    return (
      <MobileAppShell
        user={user}
        isSuperAdmin={isSuperAdmin}
        permissions={userPermissions}
        activeSection={activeSection}
        onNavigate={handleNavigate}
        onNewTripClick={handleOpenNewTrip}
        isOnline={isOnline}
        syncingPhotos={syncingPhotos}
        pendingContainerPhotos={pendingContainerPhotos}
        onSyncPendingPhotos={handleSyncPendingPhotos}
        parties={parties}
        trips={trips}
        partyPayments={partyPayments}
        tripContainerPhotos={tripContainerPhotos}
        companySettings={companySettings}
        onUploadContainerPhoto={handleUploadContainerPhoto}
        onDeleteContainerPhoto={handleDeleteContainerPhoto}
        onDiscardPendingPhoto={handleDiscardPendingPhoto}
      >
        {moduleContent}
      </MobileAppShell>
    );
  }

  return (
    <LayoutShell
      user={user}
      isSuperAdmin={isSuperAdmin}
      permissions={userPermissions}
      activeSection={activeSection}
      onNavigate={handleNavigate}
      onNewTripClick={handleOpenNewTrip}
      onOpenChecklist={() => setChecklistOpen(true)}
      checklistCompletedCount={checklistCompletedCount}
    >
      {moduleContent}
    </LayoutShell>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <ErpAppContent />
    </ErrorBoundary>
  );
}
