import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';

import { POST as staffPost, GET as staffGet } from '@/app/api/staff/[org]/[branch]/[op]/route';
import { rawSql, withTx } from '@/core/db';
import { storage } from '@/core/storage';
import { DEFAULT_DESIGN, getDesign, getOrgConfig, saveOrgConfig, STYLES, withStyle, type Design } from '@/modules/config';
import { findOrg } from '@/modules/platform';
import { staffContext } from '@/pipeline/context';
import { guestState, newDevice, resolveGuest } from '@/pipeline/guest';
import { lookOf, lookPreview, saveLook } from '@/pipeline/look';
import { createRestaurant } from '@/pipeline/setup';
import type { TenantContext } from '@/core/tenant';
import { makeOrg, META, signInAs, type TestOrg } from '../fixtures/tenants';

let A: TestOrg;
beforeAll(async () => {
  A = await makeOrg({ oneBranch: true });
});

const fresh = (ctx: TenantContext): TenantContext => ({ ...ctx, cache: new Map() });
const guestSees = async () => (await guestState(await resolveGuest(A.one.tokens[0], newDevice()))).restaurant;
const photo = async (orgId: string, color: string) => {
  const path = `org/${orgId}/uploads/${Math.random().toString(36).slice(2)}.jpg`;
  await storage().write('private', path, await sharp({ create: { width: 900, height: 600, channels: 3, background: color } }).jpeg().toBuffer(), 'image/jpeg');
  return path;
};
async function call(op: string, kind: 'GET' | 'POST', input: unknown) {
  const params = { params: Promise.resolve({ org: A.slug, branch: '_', op }) };
  const url = `http://localhost/api/staff/${A.slug}/_/${op}`;
  return kind === 'GET' ? staffGet(new NextRequest(`${url}?i=${encodeURIComponent(JSON.stringify(input))}`), params) : staffPost(new NextRequest(url, { method: 'POST', body: JSON.stringify(input) }), params);
}

describe('the restaurant’s own look (D-92)', () => {
  it('a new restaurant looks as before, and a saved look reaches the guest’s phone', async () => {
    const before = await guestSees();
    expect(before.design).toMatchObject({ style: null, font: 'modern', menu: { layout: 'list' }, notice: null });
    const ctx = await A.orgCtx();
    const design: Design = { ...withStyle(DEFAULT_DESIGN, 'desi'), notice: { on: true, text: { en: 'Closed on Monday', ur: '' } }, links: { ...DEFAULT_DESIGN.links, instagram: 'mycafe' } };
    await saveLook(ctx, { brandColor: '#7a1f3d', accentColor: '#f0a830', surface: 'warm', design });
    const after = await guestSees();
    expect(after).toMatchObject({ color: '#7a1f3d', accent: '#f0a830', surface: 'warm', design: { style: 'desi', notice: { en: 'Closed on Monday' }, links: { instagram: 'mycafe' } } });
  });

  it('the look and the feature switches never overwrite each other', async () => {
    const ctx = await A.orgCtx();
    await withTx((tx) => saveOrgConfig(tx, ctx, { modules: { 'ai.assistant': false } }));
    await saveLook(fresh(ctx), { design: withStyle(DEFAULT_DESIGN, 'grill') });
    expect((await getOrgConfig(A.id)).modules).toEqual({ 'ai.assistant': false });
    await withTx((tx) => saveOrgConfig(tx, ctx, { modules: {} }));
    expect((await getDesign(fresh(ctx))).style).toBe('grill');
  });

  it('only an upload can set the cover photo; the browser can keep it or take it away', async () => {
    const ctx = await A.orgCtx();
    const withPhoto = (p: string | null): Design => ({ ...DEFAULT_DESIGN, banner: { ...DEFAULT_DESIGN.banner, kind: 'photo', photo: p } });
    await saveLook(ctx, { design: withPhoto('org/somebody-else/menu/secret') });
    expect((await getDesign(fresh(ctx))).banner.photo).toBeNull();
    await saveLook(ctx, { design: withPhoto(null), rawPhotoPath: await photo(A.id, '#884422') });
    const saved = (await getDesign(fresh(ctx))).banner.photo!;
    expect(saved).toMatch(new RegExp(`^org/${A.id}/menu/`));
    await saveLook(ctx, { design: withPhoto('org/somebody-else/menu/secret') });
    expect((await getDesign(fresh(ctx))).banner.photo).toBe(saved);
    const seen = await guestSees();
    expect(seen.cover?.s).toContain(saved);
    expect(seen.design.banner).not.toHaveProperty('photo');
    await saveLook(ctx, { design: withPhoto(null) });
    expect((await guestSees()).cover).toBeNull();
    // A file of another restaurant is refused, and then nothing is saved at all.
    await expect(saveLook(ctx, { name: 'Changed', design: withPhoto(null), rawPhotoPath: 'org/somebody-else/uploads/x.jpg' })).rejects.toThrow();
    expect((await findOrg(A.id))!.name).not.toBe('Changed');
  });

  it('damaged settings fall back to the normal look instead of breaking the guest’s page', async () => {
    await rawSql()`update org_settings set config = jsonb_set(config, '{design}', '{"font":"<script>","links":{"website":"javascript:alert(1)"},"corners":"round"}') where org_id = ${A.id}`;
    const { design } = await guestSees();
    expect(design).toMatchObject({ font: 'modern', corners: 'round', links: { website: '' } });
  });

  it('only who may change the restaurant’s settings can read or change the look', async () => {
    await signInAs(await A.one.user('waiter'));
    expect((await call('org.look', 'GET', {})).status).toBe(403);
    expect((await call('org.branding', 'POST', { design: DEFAULT_DESIGN })).status).toBe(403);
    await signInAs((await A.orgCtx()).actor.type === 'staff' ? ((await A.orgCtx()).actor as { userId: string }).userId : '');
    expect((await call('org.look', 'GET', {})).status).toBe(200);
    expect((await call('org.branding', 'POST', { design: { ...DEFAULT_DESIGN, font: 'comic' } })).status).toBe(400);
    expect((await call('org.branding', 'POST', { design: { ...DEFAULT_DESIGN, links: { ...DEFAULT_DESIGN.links, website: 'javascript:alert(1)' } } })).status).toBe(400);
    expect((await call('org.branding', 'POST', { design: DEFAULT_DESIGN })).status).toBe(200);
  });

  it('a restaurant can start with a style; its own colour wins over the style’s', async () => {
    const make = async (slug: string, brandColor?: string) => {
      const { org } = await createRestaurant({ userId: '00000000-0000-4000-8000-0000000000f0', name: 'Founder' }, META, {
        style: 'fastfood',
        org: { slug, name: slug, planCode: 'demo', status: 'trial', brandColor },
        branch: { slug: 'main', name: 'Main' },
        owner: { displayName: 'Owner', email: `${slug}@test.local`, password: 'password-1' },
      });
      const [member] = await rawSql()<{ user_id: string }[]>`select user_id from memberships where org_id = ${org.id} limit 1`;
      return { org: (await findOrg(org.id))!, ctx: await staffContext({ userId: member.user_id }, slug, null, META) };
    };
    const n = Date.now().toString(36);
    const plain = await make(`style-${n}`);
    expect(plain.org).toMatchObject({ brandColor: STYLES.fastfood.color, accentColor: STYLES.fastfood.accent, surface: STYLES.fastfood.surface });
    expect((await lookOf(plain.ctx)).design).toEqual(withStyle(DEFAULT_DESIGN, 'fastfood'));
    expect((await make(`style2-${n}`, '#123456')).org.brandColor).toBe('#123456');
    // No menu yet: the preview shows examples, and says so.
    const empty = await lookPreview(plain.ctx);
    expect(empty.sample).toBe(true);
    expect(empty.menu.menu.items.length).toBeGreaterThan(5);
  });

  it('the preview shows the restaurant’s own menu and stores nothing', async () => {
    const count = async () => (await rawSql()<{ n: number }[]>`select (select count(*) from table_sessions where org_id = ${A.id})::int + (select count(*) from orders where org_id = ${A.id})::int as n`)[0].n;
    const before = await count();
    const p = await lookPreview(await A.orgCtx());
    expect(p.sample).toBe(false);
    expect(p.menu.menu.items.map((i) => i.nameEn)).toContain('Doodh Patti');
    expect(await count()).toBe(before);
  });
});
