import { Printer, X } from 'lucide-react';
import type { CarrierProfile, FullShipmentBundle } from '../types/shipment';

interface BillOfLadingModalProps {
  bundle: FullShipmentBundle;
  carrierProfile: CarrierProfile;
  onClose: () => void;
}

export function BillOfLadingModal({
  bundle,
  carrierProfile,
  onClose,
}: BillOfLadingModalProps) {
  const { preview, dossier } = bundle;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="max-w-3xl w-full bg-white rounded-xl border border-slate-200 overflow-hidden my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Bill of Lading & Consignment Receipt
            </h2>
            <p className="text-xs font-mono text-slate-500">
              Document #{dossier.billOfLadingNumber} · Tracking {preview.trackingNumber}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6 text-slate-900">
          {/* Carrier Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-300">
            <div>
              <h3 className="text-xl font-bold tracking-tight">{preview.carrierName}</h3>
              <p className="text-xs text-slate-600 mt-0.5">{preview.branchLabel}</p>
              <p className="text-xs text-slate-500 mt-1">
                HQ: {carrierProfile.berlinHqAddress}
              </p>
              <p className="text-xs font-mono text-slate-500 mt-0.5">
                {carrierProfile.registrationLine}
              </p>
            </div>
            <div className="sm:text-right font-mono tabular-nums space-y-1">
              <p className="text-xs text-slate-500">BILL OF LADING NO.</p>
              <p className="text-base font-bold text-slate-900">{dossier.billOfLadingNumber}</p>
              <p className="text-xs text-slate-600">Tracking: {preview.trackingNumber}</p>
            </div>
          </div>

          {/* Origin / Consignee Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pb-5 border-b border-slate-200 text-sm">
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Shipper / Dispatch Origin</p>
              <p className="font-semibold text-slate-900">{preview.originLabel}</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Service Level: {preview.serviceLevel}
              </p>
              <p className="text-xs font-mono text-slate-600 mt-0.5">
                Customs Seal: {dossier.sealNumber}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Consignee & Delivery Address</p>
              <p className="font-semibold text-slate-900">{dossier.recipientName}</p>
              <p className="text-sm text-slate-800 mt-0.5">{dossier.destinationStreetAddress}</p>
              <p className="text-xs font-mono text-slate-600 mt-0.5">
                ETA: {preview.estimatedArrival}
              </p>
            </div>
          </div>

          {/* Freight Line Item Table */}
          <table className="w-full text-left border border-slate-200 text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Cargo Description</th>
                <th className="py-2.5 px-4 text-right">Gross Weight</th>
                <th className="py-2.5 px-4">Carrier Unit</th>
                <th className="py-2.5 px-4 text-right">Distance Logged</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-3 px-4 font-medium text-slate-900">{dossier.cargoDescription}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {dossier.weightLbs.toLocaleString()} lbs
                </td>
                <td className="py-3 px-4 text-slate-700">{dossier.vehicleUnit}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {Math.round(preview.distanceCoveredMiles).toLocaleString()} /{' '}
                  {preview.totalDistanceMiles.toLocaleString()} mi
                </td>
              </tr>
            </tbody>
          </table>

          {/* Delivery Instructions & Custody Verification */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">Special Handling & Receiving Notes</p>
            <p>{dossier.deliveryInstructions || 'Standard commercial receiving signature required.'}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-6 text-xs text-slate-600">
            <div className="border-t border-slate-300 pt-2">
              <p className="font-semibold text-slate-900">Carrier Operator / Dispatch Sign-Off</p>
              <p className="mt-0.5">{dossier.driverAlias}</p>
            </div>
            <div className="border-t border-slate-300 pt-2">
              <p className="font-semibold text-slate-900">Consignee Receiving Signature</p>
              <p className="mt-0.5">Status: {preview.status.replace(/_/g, ' ')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
