import './feedback.js';
import { ensureSession, startLogin, logout, parseIdToken } from './auth.js';
import { loadRecipes, loadMealPlans, loadActiveGroup, loadStaples, loadAisleOrders } from './data/index.js';
import { renderRecipes } from './components/renderRecipes.js';
import { renderMealPlan } from './components/renderMealPlan.js';
import { renderGroceryList } from './components/renderGroceryList.js';
import { renderGroupSettings } from './components/renderGroupSettings.js';

const PORTAL_URL     = 'https://jaetill.com';
const REQUIRED_GROUP = 'meal-planner-users';

document.getElementById('sign-out-btn').addEventListener('click', () => logout());

// ── Nav ───────────────────────────────────────────────────

const navRecipes  = document.getElementById('nav-recipes');
const navMealPlan = document.getElementById('nav-mealplan');
const navGrocery  = document.getElementById('nav-grocery');
const navGroup    = document.getElementById('nav-group');

function setActiveNav(active) {
  const activeClass  = 'text-green-600';
  const inactiveClass = 'text-gray-400';
  navRecipes.className  = `flex-1 flex flex-col items-center py-2 text-xs font-medium gap-0.5 ${active === 'recipes'  ? activeClass : inactiveClass}`;
  navMealPlan.className = `flex-1 flex flex-col items-center py-2 text-xs font-medium gap-0.5 ${active === 'mealplan' ? activeClass : inactiveClass}`;
  navGrocery.className  = `flex-1 flex flex-col items-center py-2 text-xs font-medium gap-0.5 ${active === 'grocery'  ? activeClass : inactiveClass}`;
  navGroup.className    = `flex-1 flex flex-col items-center py-2 text-xs font-medium gap-0.5 ${active === 'group'    ? activeClass : inactiveClass}`;
}

navRecipes.onclick  = () => { setActiveNav('recipes');  renderRecipes(); };
navMealPlan.onclick = () => { setActiveNav('mealplan'); renderMealPlan(); };
navGrocery.onclick  = () => { setActiveNav('grocery');  renderGroceryList(); };
navGroup.onclick    = () => { setActiveNav('group');    renderGroupSettings(); };

// ── Init ──────────────────────────────────────────────────

async function init() {
  // Auth gate
  if (!(await ensureSession())) {
    return startLogin();
  }

  // Authz gate: must be in meal-planner-users group
  const claims = parseIdToken() || {};
  const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : [];
  if (!groups.includes(REQUIRED_GROUP)) {
    window.location.replace(PORTAL_URL);
    return;
  }

  try {
    await loadActiveGroup();
  } catch (err) {
    console.error('Could not load household:', err);
    // Without a household nothing can be loaded or saved, so say so instead of
    // showing an empty recipe book.
    const message = document.createElement('p');
    message.className = 'text-sm text-gray-600 p-4 text-center';
    message.textContent = 'Could not load your household. Check your connection and reload.';
    document.getElementById('app-content').replaceChildren(message);
    return;
  }
  await Promise.allSettled([loadRecipes(), loadMealPlans(), loadStaples(), loadAisleOrders()]);

  setActiveNav('recipes');
  renderRecipes();
}

window.addEventListener('DOMContentLoaded', init);
