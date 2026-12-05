// src/client/App.tsx
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { PlatformProvider, usePlatform } from './adapters/PlatformProvider';
import { detectInAppBrowser } from './utils/inAppBrowserDetector';
import { appStore, fetchAndHydrateBootstrap, useAppState } from './state/appStore';
import { InAppBrowserRescue } from './components/onboarding/InAppBrowserRescue';
import { AuthAndConsentScreen } from './components/onboarding/AuthAndConsentScreen';
import { SpokenShopSetupScreen } from './components/onboarding/SpokenShopSetupScreen';
import { AppShell } from './components/layout/AppShell';
import { VoiceCameraDock } from './components/layout/VoiceCameraDock';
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
  const { activeQrModalUri } = useAppState();
  const [svg, setSvg] = useState('');

  useEffect(() => {
    if (!activeQrModalUri) {
      setSvg('');
      return;
    }
    void printBridge.generateUpiQrSvg(activeQrModalUri.upiUri).then(setSvg).catch(() => setSvg(''));
  }, [activeQrModalUri, printBridge]);

  if (!activeQrModalUri) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-5 max-w-xs w-full text-center space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-bold text-sm truncate">{activeQrModalUri.label}</span>
          <button
            type="button"
            onClick={() => appStore.setState({ activeQrModalUri: null })}
            className="p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="text-2xl font-extrabold tabular-inr text-[#044B2D]">
          {formatInr(activeQrModalUri.amountPaise)}
        </div>
        {svg && (
          <div className="mx-auto w-52 h-52" dangerouslySetInnerHTML={{ __html: svg }} />
        )}
        <a
          href={activeQrModalUri.upiUri}
          className="block w-full py-3 rounded-xl bg-[#0A5C36] text-white font-bold text-sm"
        >
          UPI App Kholein
        </a>
      </div>
    </div>
  );
};

const RootRouter: React.FC = () => {
  const { localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [bypassInAppRescue, setBypassInAppRescue] = useState(false);
  const [showSnapModal, setShowSnapModal] = useState(false);
  const [gallaSubTab, setGallaSubTab] = useState<'GALLA' | 'STOCK'>('GALLA');
  const [manualModalTx, setManualModalTx] = useState<{ open: boolean; tx: TransactionCardDto | null }>({
    open: false,
    tx: null,
  });

  const inAppInfo = detectInAppBrowser();

  useEffect(() => {
    let active = true;
    async function boot() {
      // 1. Hydrate immediately from Dexie for zero-lag / offline cold start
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

      // 2. Refresh live state from Edge Worker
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
    return <InAppBrowserRescue info={inAppInfo} onContinueAnyway={() => setBypassInAppRescue(true)} />;
  }

  if (appState.authStatus === 'CHECKING') {
    return (
      <div className="min-h-screen bg-[#F6F4EE] flex flex-col items-center justify-center gap-3">
        <div className="w-14 h-14 rounded-2xl bg-[#0A5C36] text-white font-extrabold text-2xl flex items-center justify-center animate-pulse">
          ₹
        </div>
        <div className="text-sm font-bold text-[#3D474D]">BoloKhata khul raha hai...</div>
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
    return <SpokenShopSetupScreen shop={shop} />;
  }

  const activeStaging = appState.verifyStagingSheetId
    ? appState.pendingStaging.find((s) => s.id === appState.verifyStagingSheetId) ?? null
    : null;

  const isServiceTrade = shop.primaryVerticalMode === 'SERVICE_JOB_CARDS';

  return (
    <>
      <AppShell>
        {appState.activeTab === 'HOME' && (
          <HomeStreamScreen
            onOpenManualEntry={(tx) => setManualModalTx({ open: true, tx: tx ?? null })}
          />
        )}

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

        {appState.activeTab === 'GALLA' &&
          (isServiceTrade && shop.enableInventory ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGallaSubTab('GALLA')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    gallaSubTab === 'GALLA'
                      ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                      : 'bg-white border-[#C9C4B8] text-[#3D474D]'
                  }`}
                >
                  Galla &amp; CA Export
                </button>
                <button
                  type="button"
                  onClick={() => setGallaSubTab('STOCK')}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    gallaSubTab === 'STOCK'
                      ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                      : 'bg-white border-[#C9C4B8] text-[#3D474D]'
                  }`}
                >
                  Spare Parts Stock
                </button>
              </div>
              {gallaSubTab === 'GALLA' ? <GallaAndReportsScreen /> : <InventoryScreen />}
            </div>
          ) : (
            <GallaAndReportsScreen />
          ))}

        {appState.activeTab === 'SETTINGS' && <SettingsPrivacyScreen />}
      </AppShell>

      <VoiceCameraDock
        onOpenCameraSnap={() => setShowSnapModal(true)}
        onEditEntity={(entityType, entityId) => {
          if (entityType === 'TRANSACTION') {
            const found = appState.todayTransactions.find((t) => t.id === entityId) ?? null;
            setManualModalTx({ open: true, tx: found });
          } else if (entityType === 'JOB_CARD') {
            appStore.setState({ activeTab: 'SECONDARY', focusedJobCardId: entityId });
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
    </>
  );
};

export const App: React.FC = () => (
  <PlatformProvider>
    <RootRouter />
  </PlatformProvider>
);
