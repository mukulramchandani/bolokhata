// src/client/components/layout/MoreMenuDrawer.tsx
import React from 'react';
import { Drawer } from 'vaul';
import {
  Camera,
  PlusCircle,
  Wrench,
  Package,
  TrendingUp,
  Calculator,
  Settings,
  AlertTriangle,
  ChevronRight,
  X,
} from 'lucide-react';
import { appStore, useAppState } from '../../state/appStore';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenCameraSnap: () => void;
  onOpenManualEntry: () => void;
}

export const MoreMenuDrawer: React.FC<Props> = ({
  open,
  onOpenChange,
  onOpenCameraSnap,
  onOpenManualEntry,
}) => {
  const { shop, activeTab, openJobCards, lowStockCount, inventoryItems, pendingStaging } =
    useAppState();
  const readyJobsCount = openJobCards.filter((j) => j.status === 'READY').length;

  const navigateTo = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]" />
        <Drawer.Content className="no-print fixed bottom-0 left-0 right-0 z-50 max-w-md mx-auto bg-[#F6F4EE] rounded-t-3xl border-t border-[#C9C4B8] shadow-2xl outline-none">
          <div className="p-4 pb-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="w-12 h-1.5 rounded-full bg-[#C9C4B8] mx-auto" />

            <div className="flex items-center justify-between gap-2">
              <div>
                <Drawer.Title className="text-base font-extrabold text-[#111618]">
                  Dukaan Menu &amp; Tools
                </Drawer.Title>
                <Drawer.Description className="text-xs text-[#3D474D]">
                  {shop?.shopName ?? 'BoloKhata'} • Sabhi features ek jagah
                </Drawer.Description>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close menu"
                className="w-9 h-9 rounded-full bg-white border border-[#C9C4B8] flex items-center justify-center text-[#3D474D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1-Tap Quick Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => navigateTo(onOpenCameraSnap)}
                className="min-h-[68px] p-3 rounded-2xl bg-[#E3F7ED] border border-[#066E43]/30 text-left flex items-center gap-2.5 active:scale-[0.98] transition-transform"
              >
                <div className="w-10 h-10 rounded-xl bg-[#066E43] text-white flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#044B2D]">Parchi Scan</div>
                  <div className="text-[11px] font-semibold text-[#044B2D]/80 truncate">
                    Photo + Bolo Bill
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigateTo(onOpenManualEntry)}
                className="min-h-[68px] p-3 rounded-2xl bg-[#FFF4ED] border border-[#EA580C]/35 text-left flex items-center gap-2.5 active:scale-[0.98] transition-transform"
              >
                <div className="w-10 h-10 rounded-xl bg-[#EA580C] text-white flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#9A3412]">Manual Bill</div>
                  <div className="text-[11px] font-semibold text-[#9A3412]/80 truncate">
                    Likhkar Entry Karein
                  </div>
                </div>
              </button>
            </div>

            {/* Pending Supplier Stock-In Alert */}
            {pendingStaging.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  navigateTo(() =>
                    appStore.setState({ verifyStagingSheetId: pendingStaging[0]!.id })
                  )
                }
                className="w-full p-3.5 rounded-2xl bg-[#FFF2E0] border-2 border-[#B85600] text-[#7A3700] flex items-center justify-between gap-2 active:scale-[0.99] transition-transform"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <div className="text-left min-w-0">
                    <div className="text-sm font-extrabold">
                      {pendingStaging.length} Supplier Bill Verify Karein
                    </div>
                    <div className="text-xs font-semibold opacity-85 truncate">
                      Maal aur cost stock mein jodne ke liye check karein
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 shrink-0" />
              </button>
            )}

            {/* Navigation Modules */}
            <div className="bg-white rounded-2xl border border-[#D5D0C5] divide-y divide-[#EFECE4] overflow-hidden shadow-card">
              <button
                type="button"
                onClick={() => navigateTo(() => appStore.openAnalyticsInsights())}
                className="w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#F6F4EE]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#FFF4ED] text-[#C2410C] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111618]">
                      Bikri &amp; Maal Insights
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      Munafa, fast/slow items, reorder &amp; udhaar aging
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#3D474D] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  navigateTo(() => appStore.setState({ activeTab: 'STOCK', focusedPartyId: null }))
                }
                className={`w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#F6F4EE] ${
                  activeTab === 'STOCK' ? 'bg-[#E3F7ED]/40' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#E3F7ED] text-[#044B2D] flex items-center justify-center shrink-0">
                    <Package className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111618]">
                      Maal / Inventory &amp; Stock
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      {inventoryItems.length} items
                      {lowStockCount > 0 ? ` • ${lowStockCount} low stock` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {lowStockCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FEECEC] text-[#7F1D1D] text-[11px] font-extrabold">
                      {lowStockCount} Low
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#3D474D]" />
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  navigateTo(() => appStore.setState({ activeTab: 'JOBS', focusedPartyId: null }))
                }
                className={`w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#F6F4EE] ${
                  activeTab === 'JOBS' ? 'bg-[#E3F7ED]/40' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#EFECE4] text-[#111618] flex items-center justify-center shrink-0">
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111618]">
                      Kaam / Repair Job Cards
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      {openJobCards.length} active kaam
                      {readyJobsCount > 0 ? ` • ${readyJobsCount} pickup ready` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {readyJobsCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#E3F7ED] text-[#044B2D] text-[11px] font-extrabold">
                      {readyJobsCount} Ready
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#3D474D]" />
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  navigateTo(() =>
                    appStore.setState({
                      activeTab: 'GALLA',
                      gallaSubTab: 'GALLA',
                      focusedPartyId: null,
                    })
                  )
                }
                className="w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#F6F4EE]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#EFECE4] text-[#044B2D] flex items-center justify-center shrink-0">
                    <Calculator className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111618]">
                      Evening Galla &amp; CA Export
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      Cash count match, kharche &amp; Excel/PDF export
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#3D474D] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  navigateTo(() => appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null }))
                }
                className={`w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#F6F4EE] ${
                  activeTab === 'SETTINGS' ? 'bg-[#E3F7ED]/40' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#EFECE4] text-[#3D474D] flex items-center justify-center shrink-0">
                    <Settings className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111618]">
                      Settings, UPI QR &amp; Privacy
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      Dukaan profile, GST, phone login, install &amp; DPDP data
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#3D474D] shrink-0" />
              </button>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
