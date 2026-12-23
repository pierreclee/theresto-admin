'use client';

// Carte TheResto d'une fiche non partenaire, lue par Claude (import-menu, mode admin) à partir
// de photos ou d'un PDF : dépôt des fichiers, lecture (code TOTP, lecture comptée dans le plafond
// de 100 par jour de la plateforme), relecture (nom, prix, description, suppression d'une ligne),
// puis publication par admin_import_listing_menu (remplace la carte TheResto précédente, active).
// Les fichiers partent du navigateur vers l'Edge Function, jamais par une action serveur.
// Second parcours, sans lecture automatique : l'admin copie les consignes (menuImportPrompt.ts),
// les donne à Claude avec les photos, puis colle la réponse JSON ; elle est nettoyée comme par
// l'Edge Function (pastedMenuDraft.ts) puis ouverte dans la même relecture. Aucun code TOTP pour
// coller (rien n'est écrit) ; la publication reste la même.

import { useRef, useState } from 'react';
import { BookOpen, ClipboardCopy, FileText, Trash2, Upload, X } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { useToast } from '@/components/shared/Toaster';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useDeleteListingMenu, useSaveListingMenu } from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { MENU_FILE_ACCEPT, menuFilesProblem, prepareMenuFiles, readListingMenu } from '@/lib/listings/listingMenuImport';
import {
  draftProblems, formatPriceInput, parseMenuDraft, toImportPayload,
  type DraftGroup, type EditableDish, type EditableDraft,
} from '@/lib/listings/listingMenuDraft';
import { MENU_IMPORT_COPY_PROMPT } from '@/lib/listings/menuImportPrompt';
import { parsePastedMenu } from '@/lib/listings/pastedMenuDraft';

export const MENU_ORDER_REMINDER = 'Ordre du bouton Menu : carte TheResto, puis fichier, puis lien.';
export const PASTE_HELP = 'Donnez ces consignes et les photos de la carte à Claude, puis collez sa réponse ci-dessous.';

const inputClass = 'w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20';
const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.ceil(bytes / 1024)} Ko`);

function optionsSummary(groups: DraftGroup[]): string | null {
  const parts = groups.filter((g) => g.name.trim() && g.options.length > 0).map((g) => `${g.name} : ${g.options
    .filter((o) => o.name.trim())
    .map((o) => (o.price === null ? o.name : `${o.name} ${formatPriceInput(o.price)} €`))
    .join(', ')}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function ListingMenuImport({
  restaurantId,
  hasTheRestoMenu,
}: {
  restaurantId: string;
  hasTheRestoMenu: boolean;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [draft, setDraft] = useState<EditableDraft | null>(null);
  const [dialog, setDialog] = useState<'read' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'files' | 'paste'>('files');
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSaveListingMenu();
  const remove = useDeleteListingMenu();
  const toast = useToast();

  const filesProblem = files.length > 0 ? menuFilesProblem(files) : null;
  const problems = draft ? draftProblems(draft) : [];

  const [preparing, setPreparing] = useState(false);
  const addFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const picked = Array.from(list);
    if (inputRef.current) inputRef.current.value = '';
    setPreparing(true);
    setError('');
    try {
      const prepared = await prepareMenuFiles(picked);
      setFiles((prev) => [...prev, ...prepared.files]);
      if (prepared.errors.length) setError(prepared.errors.join(' '));
    } finally {
      setPreparing(false);
    }
  };

  const updateDish = (ci: number, di: number, patch: Partial<EditableDish>) => setDraft((d) => d && ({
    ...d,
    categories: d.categories.map((c, i) => (i !== ci ? c : {
      ...c, dishes: c.dishes.map((x, j) => (j === di ? { ...x, ...patch, doubt: null } : x)),
    })),
  }));

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(MENU_IMPORT_COPY_PROMPT);
      toast('Consignes copiées');
    } catch {
      toast('Copie impossible : ouvrez « Voir les consignes » et copiez-les à la main.', 'error');
    }
  };

  const openPasted = () => {
    const result = parsePastedMenu(pasted);
    if (!result.ok) { setPasteError(result.error); return; }
    setPasteError('');
    setError('');
    setDraft(result.draft);
  };

  const publish = async () => {
    if (!draft || problems.length > 0) return;
    setError('');
    try {
      await save.mutateAsync({ id: restaurantId, menu: toImportPayload(draft) });
      setDraft(null);
      setFiles([]);
      setPasted('');
      toast('Carte publiée');
    } catch (e) {
      setError(actionErrorMessage(e, 'Publication impossible. Réessayez.'));
    }
  };

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 space-y-4" aria-labelledby="listing-menu-import-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="listing-menu-import-title" className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
            <BookOpen size={15} className="text-[#FF6B35]" />
            Carte TheResto
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">{MENU_ORDER_REMINDER}</p>
        </div>
        {hasTheRestoMenu && !draft && (
          <button
            type="button"
            onClick={() => setDialog('delete')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 border border-red-100 rounded-lg hover:bg-red-50"
          >
            <Trash2 size={13} />
            Retirer la carte
          </button>
        )}
      </div>

      {!draft && (
        <div role="tablist" aria-label="Façon de lire la carte" className="flex flex-wrap gap-1 border-b border-gray-100">
          {([['files', 'Lecture de photos ou d’un PDF'], ['paste', 'Sans lecture automatique (copier-coller)']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={`px-3 py-1.5 text-xs font-medium -mb-px border-b-2 ${mode === value ? 'border-[#FF6B35] text-[#FF6B35]' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!draft && mode === 'paste' && (
        <div role="tabpanel" aria-label="Sans lecture automatique (copier-coller)" className="space-y-3">
          <p className="text-xs text-gray-500">{PASTE_HELP}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => { void copyPrompt(); }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              <ClipboardCopy size={13} />
              Copier les consignes
            </button>
          </div>
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer text-[#FF6B35] hover:underline w-fit">Voir les consignes</summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words bg-gray-50 border border-gray-100 rounded-lg p-3 font-mono text-[11px] text-gray-700">
              {MENU_IMPORT_COPY_PROMPT}
            </pre>
          </details>
          <label className="block text-xs font-medium text-gray-600">
            Réponse JSON
            <textarea
              value={pasted}
              rows={8}
              spellCheck={false}
              onChange={(e) => { setPasted(e.target.value); setPasteError(''); }}
              placeholder='{ "menuName": "Carte", "noMenuFound": false, "categories": [ … ], "fixedMenus": [ … ] }'
              className={`${inputClass} mt-1 font-mono text-xs`}
            />
          </label>
          {pasteError && <p role="alert" className="text-xs text-red-600">{pasteError}</p>}
          <button
            type="button"
            disabled={!pasted.trim()}
            onClick={openPasted}
            className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
          >
            Ouvrir dans la relecture
          </button>
          <p className="text-xs text-gray-500">
            Rien n’est enregistré avant « Publier la carte », qui remplace la carte TheResto actuelle.
          </p>
        </div>
      )}

      {!draft && mode === 'files' && (
        <div role="tabpanel" aria-label="Lecture de photos ou d’un PDF" className="space-y-3">
          <p className="text-xs text-gray-500">
            PDF, JPEG, PNG ou WebP : 10 fichiers et 10 Mo au plus en tout ; les photos sont réduites avant la lecture. Lus par Claude (Anthropic),
            rien n’est gardé. La carte lue remplacera la carte TheResto actuelle après votre relecture.
          </p>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer">
            <Upload size={13} />
            Ajouter des fichiers
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={MENU_FILE_ACCEPT}
              aria-label="Fichiers de la carte"
              className="sr-only"
              onChange={(e) => { void addFiles(e.target.files); }}
            />
          </label>
          {preparing && <p className="text-xs text-gray-500" role="status">Préparation des photos…</p>}
          {files.length > 0 && (
            <ul aria-label="Fichiers choisis" className="space-y-1">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 text-xs text-gray-700 bg-gray-50 rounded-lg px-2.5 py-1.5">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <FileText size={13} className="shrink-0 text-gray-400" />
                    <span className="truncate">{f.name}</span>
                    <span className="text-gray-400 shrink-0">{sizeLabel(f.size)}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Retirer ${f.name}`}
                    onClick={() => setFiles((prev) => prev.filter((_, k) => k !== i))}
                    className="text-gray-400 hover:text-red-600"
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {filesProblem && <p role="alert" className="text-xs text-red-600">{filesProblem}</p>}
          {!draft && error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <button
            type="button"
            disabled={files.length === 0 || !!filesProblem || preparing}
            onClick={() => setDialog('read')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
          >
            Lire la carte
          </button>
        </div>
      )}

      {draft && (
        <div className="space-y-4">
          <label className="block text-xs font-medium text-gray-600 max-w-sm">
            Nom de la carte
            <input value={draft.menuName} onChange={(e) => setDraft({ ...draft, menuName: e.target.value })} className={`${inputClass} mt-1`} />
          </label>

          {draft.categories.map((c, ci) => (
            <fieldset key={c.key} className="border border-gray-100 rounded-lg p-3 space-y-2">
              <legend className="sr-only">Catégorie {c.name || 'sans nom'}</legend>
              <div className="flex items-center gap-2">
                <input
                  value={c.name}
                  aria-label="Nom de la catégorie"
                  onChange={(e) => setDraft({ ...draft, categories: draft.categories.map((x, i) => (i === ci ? { ...x, name: e.target.value } : x)) })}
                  className={`${inputClass} font-semibold`}
                />
                <button
                  type="button"
                  aria-label={`Supprimer la catégorie ${c.name}`}
                  onClick={() => setDraft({ ...draft, categories: draft.categories.filter((_, i) => i !== ci) })}
                  className="text-gray-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {c.dishes.map((d, di) => {
                const options = optionsSummary(d.variantGroups);
                return (
                  <div key={d.key} className="grid grid-cols-1 sm:grid-cols-[1fr_7rem_auto] gap-2 border-t border-gray-50 pt-2">
                    <input value={d.name} aria-label="Nom du plat" onChange={(e) => updateDish(ci, di, { name: e.target.value })} className={inputClass} />
                    <input
                      value={d.price}
                      inputMode="decimal"
                      aria-label={`Prix de ${d.name || 'ce plat'}`}
                      placeholder={options ? 'Options' : 'Prix'}
                      onChange={(e) => updateDish(ci, di, { price: e.target.value })}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      aria-label={`Supprimer ${d.name || 'ce plat'}`}
                      onClick={() => setDraft({
                        ...draft,
                        categories: draft.categories.map((x, i) => (i === ci ? { ...x, dishes: x.dishes.filter((_, j) => j !== di) } : x)),
                      })}
                      className="text-gray-400 hover:text-red-600 justify-self-start sm:justify-self-center"
                    >
                      <Trash2 size={14} />
                    </button>
                    <textarea
                      value={d.description}
                      rows={1}
                      aria-label={`Description de ${d.name || 'ce plat'}`}
                      placeholder="Description"
                      onChange={(e) => updateDish(ci, di, { description: e.target.value })}
                      className={`${inputClass} sm:col-span-3`}
                    />
                    {options && <p className="text-xs text-gray-500 sm:col-span-3">Options : {options}</p>}
                    {d.doubt && <p className="text-xs text-amber-700 sm:col-span-3">À vérifier : {d.doubt}</p>}
                  </div>
                );
              })}
            </fieldset>
          ))}

          {draft.fixedMenus.map((m, mi) => (
            <fieldset key={m.key} className="border border-gray-100 rounded-lg p-3 space-y-2">
              <legend className="px-1 text-xs font-semibold text-gray-700">Menu à prix unique</legend>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_7rem_auto] gap-2">
                <input
                  value={m.name}
                  aria-label="Nom du menu"
                  onChange={(e) => setDraft({ ...draft, fixedMenus: draft.fixedMenus.map((x, i) => (i === mi ? { ...x, name: e.target.value, doubt: null } : x)) })}
                  className={inputClass}
                />
                <input
                  value={m.price}
                  inputMode="decimal"
                  aria-label={`Prix du menu ${m.name}`}
                  onChange={(e) => setDraft({ ...draft, fixedMenus: draft.fixedMenus.map((x, i) => (i === mi ? { ...x, price: e.target.value, doubt: null } : x)) })}
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label={`Supprimer le menu ${m.name}`}
                  onClick={() => setDraft({ ...draft, fixedMenus: draft.fixedMenus.filter((_, i) => i !== mi) })}
                  className="text-gray-400 hover:text-red-600 justify-self-start sm:justify-self-center"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <p className="text-xs text-gray-500">
                {m.courses.filter((c) => c.dishes.length > 0).map((c) => `${c.name} : ${c.dishes.map((d) => d.name).join(', ')}`).join(' · ')}
              </p>
              {m.doubt && <p className="text-xs text-amber-700">À vérifier : {m.doubt}</p>}
            </fieldset>
          ))}

          {problems.length > 0 && (
            <ul aria-label="À corriger avant de publier" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">
              {problems.slice(0, 10).map((p) => <li key={p}>{p}</li>)}
              {problems.length > 10 && <li>… et {problems.length - 10} autres.</li>}
            </ul>
          )}
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={publish}
              disabled={problems.length > 0 || save.isPending}
              className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
            >
              {save.isPending ? 'Publication…' : 'Publier la carte'}
            </button>
            <button
              type="button"
              onClick={() => { setDraft(null); setError(''); }}
              className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              Abandonner la lecture
            </button>
          </div>
          <p className="text-xs text-gray-500">
            La publication remplace la carte TheResto actuelle de la fiche ; la nouvelle carte est active tout de suite.
          </p>
        </div>
      )}

      {dialog === 'read' && (
        <ListingTotpModal
          title="Lire la carte"
          confirmLabel="Lire la carte"
          onClose={() => setDialog(null)}
          onConfirm={async (totpCode) => {
            try {
              await verifyTotpCode(totpCode);
            } catch (e) {
              throw new Error(e instanceof Error ? e.message : 'Code de vérification invalide');
            }
            const result = await readListingMenu(restaurantId, files);
            if (!result.ok) throw new Error(result.error);
            const parsed = parseMenuDraft(result.data?.draft);
            if (!parsed) throw new Error('Réponse illisible : réessayez avec des photos plus nettes.');
            setDraft(parsed);
          }}
        >
          <p className="text-sm text-gray-700">
            {files.length} {files.length > 1 ? 'fichiers envoyés' : 'fichier envoyé'} à Claude pour lecture (une lecture sur
            100 par jour pour toute la plateforme). Rien n’est enregistré avant « Publier la carte ».
          </p>
        </ListingTotpModal>
      )}

      {dialog === 'delete' && (
        <Modal
          isOpen
          onClose={() => setDialog(null)}
          title="Retirer la carte TheResto ?"
          size="sm"
          footer={(
            <>
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={async () => {
                  try {
                    await remove.mutateAsync(restaurantId);
                    setDialog(null);
                    toast('Carte retirée');
                  } catch (e) {
                    setDialog(null);
                    toast(actionErrorMessage(e, 'Retrait impossible.'), 'error');
                  }
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-40"
              >
                Retirer la carte
              </button>
            </>
          )}
        >
          <p className="text-sm text-gray-600">
            Le bouton Menu de l’App ouvrira alors le fichier, sinon le lien de la carte s’il y en a un.
          </p>
        </Modal>
      )}
    </section>
  );
}
