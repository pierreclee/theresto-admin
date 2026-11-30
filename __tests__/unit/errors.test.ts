import { parseSupabaseError, errorMessage, AdminError } from '@/lib/utils/errors';

// Classement des erreurs PostgreSQL / PostgREST depuis la migration vers Supabase
// (84e347a) : les codes Firebase (« permission-denied », « invalid-argument »…) ne
// sont plus reconnus.
describe('parseSupabaseError', () => {
  it('should parse permission denied error (42501)', () => {
    const error = Object.assign(new Error('new row violates row-level security policy'), { code: '42501' });
    const result = parseSupabaseError(error);
    expect(result).toBeInstanceOf(AdminError);
    expect(result.code).toBe('PERMISSION_DENIED');
  });

  it('should parse permission denied error from message', () => {
    const error = new Error('permission denied for table restaurants');
    const result = parseSupabaseError(error);
    expect(result.code).toBe('PERMISSION_DENIED');
  });

  it('should default to INTERNAL error', () => {
    const error = new Error('unknown error');
    const result = parseSupabaseError(error);
    expect(result.code).toBe('INTERNAL');
    expect(result.message).toBe('unknown error');
  });
});

describe('errorMessage', () => {
  it('returns the message of an Error', () => {
    expect(errorMessage(new Error('Code invalide'), 'repli')).toBe('Code invalide');
  });

  it('returns the message of a plain object', () => {
    expect(errorMessage({ message: 'Facteur inconnu' }, 'repli')).toBe('Facteur inconnu');
  });

  it('falls back when there is no usable message', () => {
    expect(errorMessage(new Error(''), 'repli')).toBe('repli');
    expect(errorMessage('texte', 'repli')).toBe('repli');
    expect(errorMessage(null, 'repli')).toBe('repli');
    expect(errorMessage({ message: 42 }, 'repli')).toBe('repli');
  });
});
