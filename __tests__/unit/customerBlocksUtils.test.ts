import {
  blockAuthorLabel,
  blockReasonLabel,
  formatBlockDate,
  lastBlocksPageOffset,
  normalizeBlockSearch,
  toBlockReason,
} from '@/lib/utils/customerBlocks';

describe('libellés des clients bloqués', () => {
  it.each([
    ['no_show', 'No-show répétés'],
    ['late_cancellation', 'Annulations tardives répétées'],
    ['behavior', 'Comportement inapproprié'],
    ['unpaid', 'Impayé'],
    ['other', 'Autre'],
  ] as const)('motif %s', (reason, label) => {
    expect(blockReasonLabel(reason)).toBe(label);
  });

  it('motif absent ou inconnu : « Motif non précisé »', () => {
    expect(blockReasonLabel(null)).toBe('Motif non précisé');
    expect(blockReasonLabel(toBlockReason('inconnu'))).toBe('Motif non précisé');
    expect(toBlockReason('unpaid')).toBe('unpaid');
  });

  it('auteur', () => {
    expect(blockAuthorLabel('owner')).toBe('Propriétaire');
    expect(blockAuthorLabel('staff')).toBe('Équipe');
    expect(blockAuthorLabel(null)).toBe('Inconnu');
  });
});

describe('dates', () => {
  it('en français, heure de Paris', () => {
    expect(formatBlockDate('2026-12-09T13:30:00Z')).toMatch(/^9 déc\. 2026.*14:30$/);
    expect(formatBlockDate('2026-07-01T08:00:00.123456+00:00', false)).toBe('1 juil. 2026');
  });

  it('absente ou illisible : tiret', () => {
    expect(formatBlockDate(null)).toBe('—');
    expect(formatBlockDate('pas une date')).toBe('—');
  });
});

describe('recherche et pagination', () => {
  it('recherche nettoyée et bornée', () => {
    expect(normalizeBlockSearch('  Chez Paul ')).toBe('Chez Paul');
    expect(normalizeBlockSearch('   ')).toBeNull();
    expect(normalizeBlockSearch(42)).toBeNull();
    expect(normalizeBlockSearch('a'.repeat(300))).toHaveLength(100);
  });

  it('page devenue vide : retour à la dernière page qui existe', () => {
    expect(lastBlocksPageOffset(50, 50)).toBe(0);
    expect(lastBlocksPageOffset(120, 150)).toBe(100);
    expect(lastBlocksPageOffset(0, 50)).toBe(0);
    expect(lastBlocksPageOffset(120, 50)).toBe(50);
  });
});
