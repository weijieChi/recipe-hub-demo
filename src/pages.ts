import { Router, type RequestHandler } from 'express';
import { ApiError } from './shared/api/error.dto.js';
import { accessContext, authenticated, read, tokenStatus } from './modules/auth/auth.api.routes.js';
import { listQuery, pageQuery, recipeParams } from './modules/recipes/recipes.dto.js';
import { favoriteQuery } from './modules/favorites/favorites.dto.js';
import type { recipesService } from './modules/recipes/recipes.service.js';
import type { usersService } from './modules/users/users.service.js';
import type { favoritesService } from './modules/favorites/favorites.service.js';

/** 提供伺服器端渲染的頁面，直接呼叫業務服務，避免再向自己的 API 發送 HTTP 請求。 */
export function pageRouter(optional: RequestHandler, recipes: ReturnType<typeof recipesService>,
  users: ReturnType<typeof usersService>, favorites: ReturnType<typeof favoritesService>) {
  const router = Router();
  // 只將登入狀態和是否需要恢復登入交給模板，GET 本身不延長憑證效期。
  const page: RequestHandler = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.locals.signedIn = Boolean(accessContext(res));
    res.locals.recover = !accessContext(res) && Boolean(read(req).refresh_token);
    next();
  };
  // 缺少有效登入時，有刷新憑證就先呈現恢復頁，否則導向登入頁。
  const member: RequestHandler = (req, res, next) => {
    if (accessContext(res)) { next(); return; }
    if (!read(req).refresh_token) { res.redirect('/auth/login'); return; }
    res.render('restore', { title: '恢復登入', protectedPage: true });
  };
  const secure = [optional, page, member];
  // 首頁、本人食譜與收藏清單共用列表模板，查詢範圍由當前路徑及登入身分決定。
  const browse: RequestHandler = async (req, res) => {
    const home = req.path === '/';
    const mine = req.path.startsWith('/recipes/mine');
    const saved = req.path === '/favorites' || req.path === '/favorites/';
    const filter = home ? listQuery : mine ? pageQuery : favoriteQuery;
    const result = filter.safeParse(home ? { sort: 'random', ...req.query } : req.query);
    if (!result.success) throw new ApiError('VALIDATION_ERROR');
    const { q, page: current, pageSize } = result.data;
    const query = { q, page: current, pageSize };
    const random = home && 'sort' in result.data && result.data.sort === 'random';
    const data = home ? await recipes.list({ ...query, sort: random ? 'random' : 'recent' }, accessContext(res)?.userId)
      : mine ? await recipes.mine(query, authenticated(res).userId)
      : await favorites.list(authenticated(res).userId, query, saved);
    // 保留搜尋字詞與每頁筆數，切換推薦模式時由呼叫端指定第一頁。
    function url(num: number, shuffle = false) {
      const params = new URLSearchParams({ page: String(num), pageSize: String(pageSize) });
      if (q) params.set('q', q);
      if (home) params.set('sort', shuffle ? 'random' : 'recent');
      return '?' + params.toString();
    }
    const title = home ? random ? '隨機推薦' : '最新食譜' : mine ? '我建立的食譜' : saved ? '我的收藏' : '尚未收藏';
    res.render('list', { ...data, title, home, mine, saved, favorites: !home && !mine, random, q, current, pageSize,
      recentUrl: url(1), randomUrl: url(1, true), previous: current > 1 && url(current - 1),
      next: current < data.totalPages && url(current + 1) });
  };
  router.get('/', optional, page, browse);
  router.get(['/favorites', '/favorites/unfavorited', '/recipes/mine'], ...secure, browse);
  router.get('/recipes/new', ...secure, (_req, res) => { res.render('editor', { title: '建立食譜' }); });
  // 公開詳情與編輯頁共用查詢，只有建立者可以取得編輯表單。
  const detail: RequestHandler = async (req, res) => {
    const params = recipeParams.safeParse(req.params);
    if (!params.success) throw new ApiError('VALIDATION_ERROR');
    const recipe = await recipes.detail(params.data.recipeId, accessContext(res)?.userId);
    if (/\/edit\/?$/i.test(req.path)) {
      if (!recipe.canEdit) throw new ApiError('RECIPE_NOT_FOUND');
      res.render('editor', { title: '修改食譜', ...recipe });
    } else res.render('detail', { title: recipe.name, ...recipe });
  };
  router.get('/recipes/:recipeId/edit', ...secure, detail);
  router.get('/recipes/:recipeId', optional, page, detail);
  router.get(['/auth/login', '/auth/register'], optional, page, (req, res) => {
    if (accessContext(res)) { res.redirect('/'); return; }
    const register = req.path.startsWith('/auth/register');
    res.render('auth', { register, title: register ? '建立帳號' : '會員登入', recover: false });
  });
  router.get('/users/me', ...secure, async (_req, res) => {
    const { userId, claims } = authenticated(res);
    const user = await users.getCurrentUser(userId, claims.securityStamp);
    res.render('account', { title: '個人帳號', user });
  });
  router.get('/auth/status', ...secure, (_req, res) => {
    res.render('status', { title: 'Token 狀態', token: tokenStatus(authenticated(res)) });
  });
  return router;
}
