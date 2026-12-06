// src/client/App.tsx
import React, { useEffect, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { Lock, QrCode, X } from 'lucide-react';
import { Toaster } from 'sonner';
import type { TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { PlatformProvider, usePlatform } from './adapters/PlatformProvider';
import { detectInAppBrowser } from './utils/inAppBrowserDetector';
import { appStore, fetchAndHydrateBootstrap, useAppState } from './state/appStore';
import { InAppBrowserRescue } from './components/onboarding/InAppBrowserRescue';
import { AuthAndConsentScreen } from './components/onboarding/AuthAndConsentScreen';
import { SpokenShopSetupScreen } from './components/onboarding/SpokenShopSetupScreen';
import { StartupPermissionsSheet } from './components/onboarding/StartupPermissionsSheet';
import { AppShell } from './components/layout/AppShell';
import { BoloKhataLogo } from './components/layout/BoloKhataLogo';
import { VoiceCameraDock } from './components/layout/VoiceCameraDock';
import { VoiceCaptureProvider } from './hooks/useVoiceCapture';
import { HomeStreamScreen } from './components/ledger/HomeStreamScreen';
import { ManualEntrySheet } from './components/ledger/ManualEntrySheet';
import { KhataListScreen } from './components/khata/KhataListScreen';
import { PartyDetailScreen } from './components/khata/PartyDetailScreen';
import { JobCardsScreen } from './components/jobs/JobCardsScreen';
import { PhotoPlusBoloModal } from './components/snap/PhotoPlusBoloModal';
import { InventoryScreen } from './components/inventory/InventoryScreen';
import { VerifyStockInSheet } from './components/inventory/VerifyStockInSheet';
import { GallaAndReportsScreen } from './components/galla/GallaAndReportsScreen';
import { SettingsPrivacyScreen } from './components/settings/SettingsPrivacyScreen';

const DynamicUpiQrModal: React.FC = () => {
  const { printBridge } = usePlatform();
  const { activeQrModalUri, shop } = useAppState();
  const [svg, setSvg] = useState('');

  useEffect(() => {
    if (!activeQrModalUri) {
      setSvg('');
      return;
    }
    void printBridge
      .generateUpiQrSvg(activeQrModalUri.upiUri)
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [activeQrModalUri, printBridge]);

  if (!activeQrModalUri) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#080C14]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)]">
      <div className="frosted-alabaster rounded-[24px] p-4 max-w-sm w-full border-2 border-[#059669] space-y-3 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#047857]">
              Dynamic UPI Pass • Locked
            </span>
            <h3 className="font-display text-lg font-bold text-[#0F172A] tabular-inr truncate">
              {activeQrModalUri.amountPaise > 0
                ? `${formatInr(activeQrModalUri.amountPaise)} • ${activeQrModalUri.label}`
                : activeQrModalUri.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => appStore.setState({ activeQrModalUri: null })}
            aria-label="Close QR pass"
            className="w-8 h-8 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] flex items-center justify-center text-[#0F172A] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {shop?.upiVpa && (
          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold">
            <Lock className="w-3 h-3" />
            <span>{shop.upiVpa}</span>
          </div>
        )}

        <div className="rounded-[20px] bg-[#E8EEF7] border border-[#059669] p-3.5 flex items-center gap-3.5">
          <div className="w-32 h-32 bg-white rounded-[14px] p-1.5 border-2 border-[#047857] flex items-center justify-center shrink-0">
            {svg ? (
              <div
                className="w-full h-full [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <QrCode className="w-12 h-12 text-[#047857]" />
            )}
          </div>

          <div className="flex flex-col gap-2 flex-1 min-w-0">
            <div className="flex flex-wrap gap-1">
              {['GPay', 'PhonePe', 'Paytm'].map((app) => (
                <span
                  key={app}
                  className="px-2 py-0.5 rounded-full bg-white border border-[#DCE4F0] text-[10px] font-bold text-[#0F172A]"
                >
                  {app}
                </span>
              ))}
            </div>
            <a
              href={activeQrModalUri.upiUri}
              className="w-full py-2.5 px-3 rounded-full bg-[#047857] text-white font-bold text-xs text-center shadow-sm active:scale-95 transition-transform"
            >
              UPI App Kholein
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

const RootRouter: React.FC = () => {
  const { localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [bypassInAppRescue, setBypassInAppRescue] = useState(false);
  const [showSnapModal, setShowSnapModal] = useState(false);
  const [manualModalTx, setManualModalTx] = useState<{ open: boolean; tx: TransactionCardDto | null }>({
    open: false,
    tx: null,
  });

  const inAppInfo = detectInAppBrowser();

  useEffect(() => {
    let active = true;
    async function boot() {
      const cached = await localStore.getCachedBootstrapSnapshot();
      if (active && cached?.shop) {
        appStore.setState({
          authStatus: 'AUTHENTICATED',
          shop: cached.shop,
          parties: cached.parties ?? [],
          todayTransactions: cached.todayTransactions ?? [],
          todayExpenses: cached.todayExpenses ?? [],
          openJobCards: cached.openJobCards ?? [],
          inventoryItems: cached.inventoryItems ?? [],
          pendingStaging: cached.pendingStaging ?? [],
          todayGalla: cached.todayGalla ?? null,
          totalReceivablePaise: cached.totalReceivablePaise ?? 0,
          lowStockCount: cached.lowStockCount ?? 0,
          quota: cached.quota ?? null,
        });
        const q = await localStore.listOutboundQueue(cached.shop.id);
        appStore.setState({ outboundQueue: q });
      }

      try {
        const fresh = await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
        if (fresh) {
          const q = await localStore.listOutboundQueue(fresh.shop.id);
          appStore.setState({ outboundQueue: q });
          if (q.length > 0 && navigator.onLine) {
            void syncCoordinator.flushQueue(fresh.shop.id);
          }
        }
      } catch {
        if (!cached?.shop) {
          appStore.resetUnauthenticated();
        }
      }
    }

    void boot();
    return () => {
      active = false;
    };
  }, [localStore, syncCoordinator]);

  if (inAppInfo.isInAppBrowser && !bypassInAppRescue) {
    return (
      <InAppBrowserRescue info={inAppInfo} onContinueAnyway={() => setBypassInAppRescue(true)} />
    );
  }

  if (appState.authStatus === 'CHECKING') {
    return (
      <div className="min-h-[100dvh] bg-[#F2F5FA] ambient-mesh-emerald flex flex-col items-center justify-center gap-3 px-4 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
        <BoloKhataLogo size={64} className="animate-pulse rounded-full shadow-lg" />
        <div className="font-display text-sm font-bold text-[#475569]">
          BoloKhata khul raha hai...
        </div>
      </div>
    );
  }

  if (appState.authStatus === 'UNAUTHENTICATED' || !appState.shop) {
    return <AuthAndConsentScreen />;
  }

  const { shop } = appState;
  if (shop.onboardingStep === 'CONSENT') {
    return <AuthAndConsentScreen />;
  }
  if (shop.onboardingStep === 'SPOKEN_SETUP' || shop.onboardingStep === 'UPI_SETUP') {
    return (
      <>
        <StartupPermissionsSheet />
        <SpokenShopSetupScreen shop={shop} />
      </>
    );
  }

  const activeStaging = appState.verifyStagingSheetId
    ? appState.pendingStaging.find((s) => s.id === appState.verifyStagingSheetId) ?? null
    : null;

  const isServiceTrade = shop.primaryVerticalMode === 'SERVICE_JOB_CARDS';

  return (
    <VoiceCaptureProvider>
      <StartupPermissionsSheet />
      <AppShell
        onOpenCameraSnap={() => setShowSnapModal(true)}
        onOpenManualEntry={() => setManualModalTx({ open: true, tx: null })}
      >
        <motion.div
          key={`${appState.activeTab}:${appState.focusedPartyId ?? ''}`}
          initial={{ opacity: 0.75, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          {appState.activeTab === 'HOME' && (
            <HomeStreamScreen
              onOpenManualEntry={(tx) => setManualModalTx({ open: true, tx: tx ?? null })}
              onOpenCameraSnap={() => setShowSnapModal(true)}
            />
          )}

          {appState.activeTab === 'JOBS' && <JobCardsScreen />}
          {appState.activeTab === 'STOCK' && <InventoryScreen />}
          {appState.activeTab === 'SECONDARY' &&
            (isServiceTrade ? <JobCardsScreen /> : <InventoryScreen />)}

          {appState.activeTab === 'KHATA' &&
            (appState.focusedPartyId ? (
              <PartyDetailScreen
                partyId={appState.focusedPartyId}
                onBack={() => appStore.setState({ focusedPartyId: null })}
                onEditTx={(tx) => setManualModalTx({ open: true, tx })}
              />
            ) : (
              <KhataListScreen
                onSelectParty={(partyId) => appStore.setState({ focusedPartyId: partyId })}
              />
            ))}

          {appState.activeTab === 'GALLA' && <GallaAndReportsScreen />}

          {appState.activeTab === 'SETTINGS' && <SettingsPrivacyScreen />}
        </motion.div>
      </AppShell>

      <VoiceCameraDock
        onOpenCameraSnap={() => setShowSnapModal(true)}
        onOpenManualEntry={() => setManualModalTx({ open: true, tx: null })}
        onEditEntity={(entityType, entityId) => {
          if (entityType === 'TRANSACTION') {
            const found = appState.todayTransactions.find((t) => t.id === entityId) ?? null;
            setManualModalTx({ open: true, tx: found });
          } else if (entityType === 'JOB_CARD') {
            appStore.setState({ activeTab: 'JOBS', focusedJobCardId: entityId });
          } else {
            appStore.setState({ activeTab: 'GALLA' });
          }
        }}
      />

      {showSnapModal && <PhotoPlusBoloModal onClose={() => setShowSnapModal(false)} />}

      {manualModalTx.open && (
        <ManualEntrySheet
          editingTx={manualModalTx.tx}
          onClose={() => setManualModalTx({ open: false, tx: null })}
        />
      )}

      {activeStaging && (
        <VerifyStockInSheet
          staging={activeStaging}
          onClose={() => appStore.setState({ verifyStagingSheetId: null })}
        />
      )}

      <DynamicUpiQrModal />
    </VoiceCaptureProvider>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { errorMessage: string | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): { errorMessage: string } {
    return { errorMessage: error?.message || 'Unexpected UI error' };
  }

  override render() {
    if (this.state.errorMessage) {
      return (
        <div className="min-h-[100dvh] bg-[#F2F5FA] ambient-mesh-emerald flex items-center justify-center p-4">
          <div className="frosted-alabaster rounded-[28px] p-6 max-w-sm w-full border border-[#DCE4F0] text-center space-y-3 shadow-xl">
            <BoloKhataLogo size={48} className="mx-auto rounded-full" />
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Screen reload karne ki zaroorat hai
            </h2>
            <p className="text-xs text-[#5C6B80] break-words">{this.state.errorMessage}</p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  appStore.setState({ activeTab: 'HOME', gallaSubTab: 'GALLA', focusedPartyId: null });
                  this.setState({ errorMessage: null });
                }}
                className="flex-1 py-2.5 rounded-full bg-[#080C14] text-[#00F5A0] text-xs font-bold cursor-pointer"
              >
                Home Par Jaayein
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-2.5 rounded-full bg-white border border-[#DCE4F0] text-[#0F172A] text-xs font-bold cursor-pointer"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const App: React.FC = () => (
  <MotionConfig reducedMotion="user">
    <PlatformProvider>
      <Toaster
        position="top-center"
        richColors
        closeButton
        expand={false}
        offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        mobileOffset={{
          top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          left: 12,
          right: 12,
        }}
        toastOptions={{
          className: 'font-sans text-xs font-bold rounded-full shadow-lg',
        }}
      />
      <AppErrorBoundary>
        <RootRouter />
      </AppErrorBoundary>
    </PlatformProvider>
  </MotionConfig>
);
