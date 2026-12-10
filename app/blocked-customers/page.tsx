'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Search } from 'lucide-react';
import { CustomerBlocksTable } from '@/components/customerBlocks/CustomerBlocksTable';
import { useCustomerBlocks } from '@/lib/hooks/useCustomerBlocks';
import { actionErrorMessage } from '@/lib/api/actionResult';
import {
  CUSTOMER_BLOCKS_PAGE_SIZE,
  CUSTOMER_BLOCKS_SEARCH_MAX,
  lastBlocksPageOffset,
  normalizeBlockSearch,
} from '@/lib/utils/customerBlocks';

const SEARCH_DELAY_MS = 400;

// Clients bloqués par un restaurant (liste noire du CRM de l'app ; contrat : migration
// 20261222110000_crm_customer_blocklist.sql du dépôt de l'app, section 7).
export default function BlockedCustomersPage() {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const { data, isPending, error, isFetching, isPlaceholderData } = useCustomerBlocks(search, offset);
  const total = data?.total ?? 0;

  // Recherche lancée après une courte pause de saisie, depuis la première page.
  useEffect(() => {
    const next = normalizeBlockSearch(input) ?? '';
    if (next === search) return;
    const timer = setTimeout(() => {
      setSearch(next);
      setOffset(0);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input, search]);

  // Page devenue vide (levée du dernier blocage de la dernière page) : retour à la dernière page
  // qui existe (mise à jour pendant le rendu, sans effet).
  const lastOffset = data && !isPlaceholderData ? lastBlocksPageOffset(data.total, offset) : offset;
  if (lastOffset !== offset) setOffset(lastOffset);

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Ban size={20} className="text-[#FF6B35]" />
          <h2 className="text-xl font-bold text-gray-900">Clients bloqués</h2>
        </div>
        <p className="text-sm text-gray-500 mt-0.5 max-w-2xl">
          Clients qu’un restaurant a bloqués dans son CRM : ils ne peuvent plus réserver en ligne chez lui jusqu’à la
          fin du blocage. Levez un blocage en cas d’abus ou de plainte justifiée du client. Blocages en cours seulement,
          du plus récent au plus ancien.
        </p>
      </div>

      <section className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="px-4 md:px-5 py-4 border-b border-gray-50">
          <label className="relative block max-w-md">
            <span className="sr-only">Rechercher un client ou un restaurant</span>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input
              type="search"
              value={input}
              maxLength={CUSTOMER_BLOCKS_SEARCH_MAX}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nom, e-mail du client ou restaurant"
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6B35]/30 focus:border-[#FF6B35]"
            />
          </label>
        </div>

        <div className="p-4 md:p-5">
          {error ? (
            <p role="alert" className="text-sm text-red-600 py-6 text-center flex items-center justify-center gap-2">
              <AlertTriangle size={15} />
              {actionErrorMessage(error, 'Impossible de charger les clients bloqués.')}
            </p>
          ) : isPending ? (
            <p className="text-sm text-gray-400 py-6 text-center">Chargement…</p>
          ) : data.items.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">
              {search ? 'Aucun blocage ne correspond à la recherche.' : 'Aucun client bloqué.'}
            </p>
          ) : (
            <div className={isFetching ? 'opacity-60' : ''}>
              <CustomerBlocksTable blocks={data.items} />
            </div>
          )}
        </div>

        {total > CUSTOMER_BLOCKS_PAGE_SIZE && (
          <div className="px-5 py-3 border-t border-gray-50 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
            <span>
              {offset + 1}–{Math.min(offset + CUSTOMER_BLOCKS_PAGE_SIZE, total)} sur {total}
            </span>
            <div className="flex gap-2">
              <button
                disabled={offset === 0 || isPlaceholderData}
                onClick={() => setOffset(Math.max(0, offset - CUSTOMER_BLOCKS_PAGE_SIZE))}
                className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40"
              >
                Précédent
              </button>
              <button
                disabled={offset + CUSTOMER_BLOCKS_PAGE_SIZE >= total || isPlaceholderData}
                onClick={() => setOffset(offset + CUSTOMER_BLOCKS_PAGE_SIZE)}
                className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
