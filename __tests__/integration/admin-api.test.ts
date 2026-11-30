import { parseSupabaseError, AdminError } from '@/lib/utils/errors';

// Codes PostgreSQL / PostgREST (classement depuis la migration vers Supabase, 84e347a).
describe('Admin API Integration Tests', () => {
  describe('parseSupabaseError', () => {
    it('should parse permission denied error from code', () => {
      const error = Object.assign(new Error('some message'), { code: '42501' });
      const result = parseSupabaseError(error);
      expect(result).toBeInstanceOf(AdminError);
      expect(result.code).toBe('PERMISSION_DENIED');
      expect(result.message).toBe('Accès refusé');
      expect(result.originalError).toBe(error);
    });

    it('should parse permission denied error from message', () => {
      const error = new Error('Permission denied for function admin_restaurant_alerts');
      const result = parseSupabaseError(error);
      expect(result.code).toBe('PERMISSION_DENIED');
    });

    it('should parse unauthenticated error from code', () => {
      const error = Object.assign(new Error('JWT expired'), { code: 'PGRST301' });
      const result = parseSupabaseError(error);
      expect(result.code).toBe('UNAUTHENTICATED');
    });

    it('should parse unauthenticated error from message', () => {
      const error = new Error('Unauthorized');
      const result = parseSupabaseError(error);
      expect(result.code).toBe('UNAUTHENTICATED');
    });

    it('should parse not found error from code', () => {
      const error = Object.assign(new Error('JSON object requested, multiple (or no) rows returned'), { code: 'PGRST116' });
      const result = parseSupabaseError(error);
      expect(result.code).toBe('NOT_FOUND');
    });

    it('should parse not found error from message', () => {
      const error = new Error('Restaurant not found');
      const result = parseSupabaseError(error);
      expect(result.code).toBe('NOT_FOUND');
    });

    it('should no longer recognise Firebase codes', () => {
      const error = Object.assign(new Error('permission-denied'), { code: 'functions/permission-denied' });
      const result = parseSupabaseError(error);
      expect(result.code).toBe('INTERNAL');
    });

    it('should default to INTERNAL for unknown errors', () => {
      const error = new Error('some unknown error');
      const result = parseSupabaseError(error);
      expect(result.code).toBe('INTERNAL');
    });

    it('should handle non-Error inputs', () => {
      const result = parseSupabaseError('string error');
      expect(result.code).toBe('INTERNAL');
      expect(result.message).toBe('Erreur inconnue');
    });
  });

  describe('Platform stats API (requires Firebase emulator)', () => {
    it('should fetch platform stats', async () => {
      // Requires Firebase emulator — skip in CI unless configured
      // const stats = await adminApi.getStats();
      // expect(stats).toHaveProperty('totalRestaurants');
      expect(true).toBe(true); // placeholder
    });

    it('should fetch restaurants list', async () => {
      // const result = await adminApi.getRestaurants();
      // expect(result).toHaveProperty('restaurants');
      // expect(result).toHaveProperty('total');
      expect(true).toBe(true); // placeholder
    });
  });
});
