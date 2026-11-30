import * as actions from '@/lib/actions/users';
import { ActionError, unwrapAction } from '@/lib/api/actionResult';

// Consultations journalisées : refus faute de journal levé côté navigateur (message lisible).
export const usersApi = {
  listUsers: (opts: Parameters<typeof actions.listUsersAction>[0]) => unwrapAction(actions.listUsersAction(opts)),
  getUser: (userId: string) => unwrapAction(actions.getUserAction(userId)),
  getCrmProfile: (userId: string) => unwrapAction(actions.getCrmProfileAction(userId)),
  getBookingDetail: (userId: string, bookingId: string) =>
    unwrapAction(actions.getUserBookingDetailAction(userId, bookingId)),
  getPrivatizationDetail: (userId: string, privatizationId: string) =>
    unwrapAction(actions.getUserPrivatizationDetailAction(userId, privatizationId)),
  getPrivatizationConversation: (userId: string, privatizationId: string) =>
    unwrapAction(actions.getPrivatizationConversationAction(userId, privatizationId)),
  /** Lien signé de 5 minutes vers un fichier de la conversation (jamais l'URL enregistrée). */
  getChatFileUrl: async (userId: string, privatizationId: string, storedUrl: string): Promise<string> => {
    const r = await actions.getChatFileUrlAction(userId, privatizationId, storedUrl);
    if (!r.ok) throw new ActionError(r.error, r.code);
    return r.url;
  },
  moderateUser: actions.moderateUserAction,
};
