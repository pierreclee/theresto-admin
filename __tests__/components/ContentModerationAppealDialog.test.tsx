import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ActionError } from '@/lib/api/actionResult';
import type { AppealDetail } from '@/lib/types/contentModeration';

// Contestations (lot 3, art. 20 DSA) : fiche d'une contestation (explication, décision contestée,
// masquage) et décision (maintenue ou annulée, fondement, levée de sanction, « même admin », TOTP).

const mutateAsync = jest.fn();
let detail: AppealDetail | undefined;
let fetchError: Error | null = null;

jest.mock('@/lib/hooks/useContentModeration', () => ({
  useModerationAppeal: () => ({ data: detail, error: fetchError, isPending: !detail && !fetchError }),
  useDecideModerationAppeal: () => ({ mutateAsync, isPending: false }),
}));

import { ContentModerationAppealDialog } from '@/components/moderation/ContentModerationAppealDialog';

const base: AppealDetail = {
  appeal: {
    id: 'a1', role: 'author', channel: 'app', status: 'open', explanation: 'Mon avis est exact.',
    createdAt: '2026-12-10T10:00:00Z', decidedAt: null, finalDecisionId: null, finalOutcome: null,
    finalStatement: null, finalReporterStatement: null, finalSanctionLifted: false,
  },
  decision: {
    id: 'd1', outcome: 'hidden', ground: 'terms', groundDetail: 'CGU 10.3', statement: 'Propos injurieux.',
    sanction: 'user_suspended', sanctionActive: true, targetGone: false, reportCount: 2, appealOf: null,
    provisionalHiddenAt: null, decidedByEmail: 'admin1@theresto.fr', createdAt: '2026-12-09T10:00:00Z',
  },
  target: { kind: 'review', id: 't1', key: '' },
  restaurant: { id: 'r1', name: 'Chez Paul' },
  masking: { moderatedContentId: 'm1', active: true, liftedReason: null, hiddenAt: '2026-12-09T10:00:00Z' },
  otherOpenAppeals: 0,
  sameAdmin: false,
};

const fill = (statement: string) => {
  fireEvent.change(screen.getByLabelText('Motivation'), { target: { value: statement } });
  fireEvent.change(screen.getByLabelText(/code/i), { target: { value: '123456' } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la décision' }));

beforeEach(() => {
  mutateAsync.mockReset();
  fetchError = null;
  detail = JSON.parse(JSON.stringify(base)) as AppealDetail;
});

describe('Fiche d’une contestation', () => {
  it('affiche l’explication, la décision contestée et la case de levée de sanction', () => {
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Contestation' })).toBeInTheDocument();
    expect(screen.getByText('Mon avis est exact.')).toBeInTheDocument();
    expect(screen.getByText('Propos injurieux.')).toBeInTheDocument();
    expect(screen.getByText(/admin1@theresto\.fr/)).toBeInTheDocument();
    expect(screen.getByText(/Suspension du compte auteur · en vigueur/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Lever la sanction (décision modifiée)')).toBeNull();
    fireEvent.click(screen.getByLabelText('Maintenir le masquage'));
    expect(screen.getByLabelText('Lever la sanction (décision modifiée)')).toBeInTheDocument();
    // Fondement repris de la décision contestée, modifiable.
    expect(screen.getByLabelText('Précision du fondement')).toHaveValue('CGU 10.3');
  });

  it('auteur, maintenue avec levée de la sanction : envoyée telle quelle, puis fermeture', async () => {
    const onClose = jest.fn();
    mutateAsync.mockResolvedValue({});
    render(<ContentModerationAppealDialog appealId="a1" onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Maintenir le masquage'));
    fireEvent.click(screen.getByLabelText('Lever la sanction (décision modifiée)'));
    fill('Masquage maintenu, suspension levée.');
    submit();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      appealId: 'a1', role: 'author', outcome: 'upheld', ground: 'terms', groundDetail: 'CGU 10.3',
      statement: 'Masquage maintenu, suspension levée.', liftSanction: true, sameAdminConfirmed: false, totpCode: '123456',
    }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('auteur, annulée : sanction levée d’office annoncée, ni fondement ni case', () => {
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('Annuler : rétablir le contenu'));
    expect(screen.getByText('La sanction sera levée.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Précision du fondement')).toBeNull();
    expect(screen.queryByLabelText('Lever la sanction (décision modifiée)')).toBeNull();
  });

  it('même admin : case de confirmation obligatoire', async () => {
    detail = { ...base, sameAdmin: true };
    mutateAsync.mockResolvedValue({});
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByText('Vous avez pris la décision contestée.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Annuler : rétablir le contenu'));
    fill('Avis conforme après réexamen.');
    expect(screen.getByRole('button', { name: 'Enregistrer la décision' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Je suis seul à pouvoir réexaminer/));
    submit();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      appealId: 'a1', role: 'author', outcome: 'overturned', ground: null, groundDetail: '',
      liftSanction: false, sameAdminConfirmed: true, totpCode: '123456' })));
  });

  it('signaleur : fondement exigé pour annuler (masquer)', () => {
    detail = { ...base, appeal: { ...base.appeal, role: 'reporter' }, decision: { ...base.decision, outcome: 'rejected',
      ground: null, groundDetail: null, sanction: 'none', sanctionActive: false } };
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByLabelText('Maintenir le rejet')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Annuler : masquer le contenu'));
    fill('Prix barré jamais pratiqué.');
    submit();
    expect(screen.getByText('Choisissez le fondement de la décision.')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('signaleur : motivation pour le signaleur obligatoire, avec compteur, puis envoyée', async () => {
    detail = { ...base, appeal: { ...base.appeal, role: 'reporter' }, decision: { ...base.decision, outcome: 'rejected',
      ground: null, groundDetail: null, sanction: 'none', sanctionActive: false } };
    mutateAsync.mockResolvedValue({});
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    const field = screen.getByLabelText('Motivation pour le signaleur');
    expect(field).toHaveAttribute('maxLength', '2000');
    expect(screen.getByText('Ne nommez pas l’auteur du contenu ; cette motivation est envoyée au signaleur.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Maintenir le rejet'));
    fill('Offre conforme à nos conditions.');
    submit();
    expect(screen.getByText('Motivation pour le signaleur : entre 10 et 2 000 caractères.')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '  Après réexamen, le contenu reste en ligne.  ' } });
    expect(screen.getByText(/^42 \/ 2.000$/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: '123456' } });
    submit();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      role: 'reporter', outcome: 'upheld', statement: 'Offre conforme à nos conditions.',
      reporterStatement: 'Après réexamen, le contenu reste en ligne.' })));
  });

  it('auteur : pas de motivation pour le signaleur', async () => {
    mutateAsync.mockResolvedValue({});
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.queryByLabelText('Motivation pour le signaleur')).toBeNull();
    fireEvent.click(screen.getByLabelText('Annuler : rétablir le contenu'));
    fill('Avis conforme après réexamen.');
    submit();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0]).not.toHaveProperty('reporterStatement');
  });

  it('contestation et décision anonymisées (lot 4) : mention de la durée de conservation', () => {
    detail = { ...base, appeal: { ...base.appeal, explanation: null }, decision: { ...base.decision, statement: null } };
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getAllByText("Effacé à l'issue de la durée de conservation")).toHaveLength(2);
    expect(screen.queryByText('Mon avis est exact.')).toBeNull();
  });

  it('contestation de signaleur traitée : motivation envoyée au signaleur affichée', () => {
    detail = { ...base, appeal: { ...base.appeal, role: 'reporter', status: 'decided', decidedAt: '2026-12-11T10:00:00Z',
      finalOutcome: 'rejected', finalStatement: 'Offre conforme.', finalReporterStatement: 'Votre signalement n’est pas retenu.' },
      decision: { ...base.decision, outcome: 'rejected', ground: null, groundDetail: null, sanction: 'none', sanctionActive: false } };
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByText('Motivation envoyée au signaleur')).toBeInTheDocument();
    expect(screen.getByText('Votre signalement n’est pas retenu.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Motivation pour le signaleur')).toBeNull();
  });

  it('refus de l’envoi (déjà traitée) : message affiché, fenêtre ouverte, code effacé', async () => {
    const onClose = jest.fn();
    mutateAsync.mockRejectedValue(new Error('Cette contestation a déjà été traitée : rechargez la liste.'));
    render(<ContentModerationAppealDialog appealId="a1" onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Annuler : rétablir le contenu'));
    fill('Avis conforme après réexamen.');
    submit();
    expect(await screen.findByText('Cette contestation a déjà été traitée : rechargez la liste.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/code/i)).toHaveValue('');
  });

  it('contestation traitée : lecture seule avec l’issue', () => {
    detail = { ...base, appeal: { ...base.appeal, status: 'decided', decidedAt: '2026-12-11T10:00:00Z',
      finalOutcome: 'restored', finalStatement: 'Rétabli après réexamen.', finalSanctionLifted: true } };
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByText('Rétabli')).toBeInTheDocument();
    expect(screen.getByText('Rétabli après réexamen.')).toBeInTheDocument();
    expect(screen.getByText('Sanction levée.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la décision' })).not.toBeInTheDocument();
  });

  it('« Ouvrir le contenu » : fiche de la cible ; Échap ferme', () => {
    const onOpenTarget = jest.fn();
    const onClose = jest.fn();
    render(<ContentModerationAppealDialog appealId="a1" onClose={onClose} onOpenTarget={onOpenTarget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le contenu' }));
    expect(onOpenTarget).toHaveBeenCalledWith({ kind: 'review', id: 't1', key: '' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('lecture refusée : message lisible', () => {
    detail = undefined;
    fetchError = new ActionError('Contestation introuvable : rechargez la liste.', 'not-found');
    render(<ContentModerationAppealDialog appealId="a1" onClose={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Contestation introuvable : rechargez la liste.');
  });
});
