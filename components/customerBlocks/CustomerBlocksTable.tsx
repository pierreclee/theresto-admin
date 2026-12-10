'use client';

// Clients bloqués par un restaurant (contrat : migration 20261222110000_crm_customer_blocklist.sql
// du dépôt theresto_app, section 7). « Lever le blocage » demande une confirmation, puis la
// liste est rechargée ; un blocage reposé ou levé entre-temps est refusé par la base (PT409).

import { useState } from 'react';
import NextLink from 'next/link';
import { Unlock } from 'lucide-react';
import { Badge } from '@/components/shared/Badge';
import { Modal } from '@/components/shared/Modal';
import { useToast } from '@/components/shared/Toaster';
import { useLiftCustomerBlock } from '@/lib/hooks/useCustomerBlocks';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { blockAuthorLabel, blockReasonLabel, formatBlockDate } from '@/lib/utils/customerBlocks';
import type { CustomerBlock } from '@/lib/types/customerBlocks';

const customerLabel = (block: CustomerBlock) => block.customer_name?.trim() || 'Client sans nom';

export function CustomerBlocksTable({ blocks }: { blocks: CustomerBlock[] }) {
  const [selected, setSelected] = useState<CustomerBlock | null>(null);
  const [liftError, setLiftError] = useState('');
  const lift = useLiftCustomerBlock();
  const toast = useToast();

  const close = () => {
    setSelected(null);
    setLiftError('');
  };

  const confirmLift = async (block: CustomerBlock) => {
    setLiftError('');
    try {
      await lift.mutateAsync({ customerId: block.customer_id, expectedBlockedAt: block.blocked_at });
      close();
      toast('Blocage levé');
    } catch (e) {
      setLiftError(actionErrorMessage(e, 'Impossible de lever le blocage.'));
    }
  };

  return (
    <>
      {/* Téléphone : une carte par blocage, mêmes informations et action que la ligne. */}
      <ul aria-label="Clients bloqués" className="md:hidden space-y-3">
        {blocks.map((b) => (
          <li key={b.customer_id} className="rounded-xl border border-gray-100 p-4 space-y-2.5 text-sm">
            <div className="min-w-0">
              <CustomerCell block={b} />
              <p className="text-xs text-gray-500 mt-1">
                <RestaurantLink block={b} />
              </p>
            </div>
            <ReasonCell block={b} />
            <DatesCell block={b} />
            <p className="text-xs text-gray-500">
              Par : {blockAuthorLabel(b.blocked_by_role)} · <CountersText block={b} />
            </p>
            <LiftButton block={b} onLift={setSelected} />
          </li>
        ))}
      </ul>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[960px] lg:min-w-0 text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-400">
              <th className="font-medium py-2 pr-4">Client</th>
              <th className="font-medium py-2 pr-4">Restaurant</th>
              <th className="font-medium py-2 pr-4">Motif</th>
              <th className="font-medium py-2 pr-4">Période</th>
              <th className="font-medium py-2 pr-4">Par</th>
              <th className="font-medium py-2 pr-4">Historique</th>
              <th className="font-medium py-2" />
            </tr>
          </thead>
          <tbody>
            {blocks.map((b) => (
              <tr key={b.customer_id} className="border-t border-gray-50 align-top">
                <td className="py-2.5 pr-4 max-w-[16rem]">
                  <CustomerCell block={b} />
                </td>
                <td className="py-2.5 pr-4">
                  <RestaurantLink block={b} />
                </td>
                <td className="py-2.5 pr-4 max-w-xs">
                  <ReasonCell block={b} />
                </td>
                <td className="py-2.5 pr-4 whitespace-nowrap">
                  <DatesCell block={b} />
                </td>
                <td className="py-2.5 pr-4 whitespace-nowrap">{blockAuthorLabel(b.blocked_by_role)}</td>
                <td className="py-2.5 pr-4 text-gray-600">
                  <CountersText block={b} />
                </td>
                <td className="py-2.5 text-right whitespace-nowrap">
                  <LiftButton block={b} onLift={setSelected} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <Modal
          isOpen
          onClose={close}
          title="Lever le blocage ?"
          size="sm"
          footer={
            <>
              <button
                onClick={close}
                disabled={lift.isPending}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                onClick={() => confirmLift(selected)}
                disabled={lift.isPending}
                className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-xl disabled:opacity-50"
              >
                {lift.isPending ? 'Levée…' : 'Lever le blocage'}
              </button>
            </>
          }
        >
          <p className="text-sm text-gray-600">
            {customerLabel(selected)} pourra de nouveau réserver en ligne chez « {selected.restaurant_name || 'ce restaurant'} ».
            Le restaurant n’est pas prévenu et pourra le bloquer de nouveau. La levée est inscrite au journal
            d’administration.
          </p>
          {liftError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mt-3">
              {liftError}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}

// Morceaux communs à la ligne du tableau (bureau) et à la carte (téléphone).

function CustomerCell({ block }: { block: CustomerBlock }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <p className="font-medium text-gray-900 break-words">
        {customerLabel(block)}{' '}
        <Badge label={block.has_account ? 'Compte TheResto' : 'Sans compte'} variant={block.has_account ? 'primary' : 'gray'} size="sm" />
      </p>
      {block.customer_email && (
        <a href={`mailto:${block.customer_email}`} className="block text-[#FF6B35] hover:underline break-all text-xs">
          {block.customer_email}
        </a>
      )}
      {block.customer_phone && (
        <a href={`tel:${block.customer_phone}`} className="block text-[#FF6B35] hover:underline text-xs">
          {block.customer_phone}
        </a>
      )}
      {!block.customer_email && !block.customer_phone && <p className="text-xs text-gray-400">Aucune coordonnée</p>}
    </div>
  );
}

function RestaurantLink({ block }: { block: CustomerBlock }) {
  return (
    <NextLink href={`/restaurants/${block.restaurant_id}`} className="text-[#FF6B35] hover:underline break-words">
      {block.restaurant_name || 'Restaurant sans nom'}
    </NextLink>
  );
}

function ReasonCell({ block }: { block: CustomerBlock }) {
  return (
    <div>
      <p className={block.reason ? 'text-gray-900' : 'text-gray-500 italic'}>{blockReasonLabel(block.reason)}</p>
      {block.note && <p className="text-xs text-gray-600 mt-0.5 break-words whitespace-pre-line">{block.note}</p>}
    </div>
  );
}

function DatesCell({ block }: { block: CustomerBlock }) {
  return (
    <div className="text-xs text-gray-600 space-y-0.5">
      <p>Depuis le {formatBlockDate(block.blocked_at)}</p>
      <p>Jusqu’au {formatBlockDate(block.blocked_until)}</p>
    </div>
  );
}

function CountersText({ block }: { block: CustomerBlock }) {
  return (
    <span>
      {block.no_show_count} no-show · {block.cancelled_count} annulation{block.cancelled_count > 1 ? 's' : ''}
    </span>
  );
}

function LiftButton({ block, onLift }: { block: CustomerBlock; onLift: (block: CustomerBlock) => void }) {
  return (
    <button
      onClick={() => onLift(block)}
      aria-label={`Lever le blocage de ${customerLabel(block)}`}
      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors"
    >
      <Unlock size={13} />
      Lever le blocage
    </button>
  );
}
