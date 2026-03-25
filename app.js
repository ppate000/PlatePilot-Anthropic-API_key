const API_URL = "https://api.anthropic.com/v1/messages";

const elements = {
  apiBanner: document.getElementById("apiBanner"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  searchInput: document.getElementById("searchInput"),
  searchBtn: document.getElementById("searchBtn"),
  suggestions: document.getElementById("suggestions"),
  statusBar: document.getElementById("statusBar"),
  errorBar: document.getElementById("errorBar"),
  content: document.getElementById("content"),
  mainArea: document.getElementById("mainArea"),
  heroSection: document.getElementById("heroSection")
};

let apiKey = "";
let state = {
  phase: "idle",
  results: [],
  selected: null,
  servings: 4,
  baseServings: 4,
  recipe: null
};

function init() {
  elements.apiKeyInput.addEventListener("input", handleApiKeyInput);
  elements.searchBtn.addEventListener("click", doSearch);
  elements.searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doSearch();
  });

  document.addEventListener("click", handleDocumentClick);
}

function handleDocumentClick(event) {
  const searchSuggestion = event.target.closest("[data-search]");
  if (searchSuggestion) {
    elements.searchInput.value = searchSuggestion.dataset.search;
    doSearch();
    return;
  }

  const recipeCard = event.target.closest("[data-recipe-index]");
  if (recipeCard) {
    selectRecipe(Number(recipeCard.dataset.recipeIndex));
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;

  const action = actionButton.dataset.action;
  if (action === "back-results") goBack();
  if (action === "decrease-servings") changeServings(-1);
  if (action === "increase-servings") changeServings(1);
  if (action === "fetch-recipe") fetchRecipe();
  if (action === "back-servings") backToServings();
  if (action === "reset") resetAll();
}

function handleApiKeyInput() {
  apiKey = elements.apiKeyInput.value.trim();
  const valid = apiKey.startsWith("sk-ant-");
  elements.apiBanner.style.background = valid ? "var(--success-bg)" : "var(--accent-bg)";
  elements.apiBanner.style.borderBottomColor = valid ? "rgba(46,125,50,0.2)" : "var(--accent-border)";
  elements.apiKeyInput.style.borderColor = valid ? "var(--success)" : "";
}

function getHeaders() {
  return {
    "Content-Type": "application/json",
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
    ...(apiKey ? { "x-api-key": apiKey } : {})
  };
}

function setStatus(message, loading = false) {
  elements.statusBar.innerHTML = message
    ? `<div class="status-bar">${loading ? '<div class="spinner"></div>' : ''}${message}</div>`
    : "";
}

function setError(message) {
  elements.errorBar.innerHTML = message ? `<div class="error-box">${message}</div>` : "";
}

function scrollToMain() {
  elements.mainArea.scrollIntoView({ behavior: "smooth", block: "start" });
}

function frac(n) {
  if (n == null || n === 0) return "0";
  if (n >= 100) return Math.round(n).toString();
  const whole = Math.floor(n);
  const dec = n - whole;
  if (dec < 0.08) return whole > 0 ? String(whole) : "0";
  if (dec > 0.92) return String(whole + 1);

  const pairs = [[1,8],[1,4],[1,3],[3,8],[1,2],[5,8],[2,3],[3,4],[7,8]];
  let best = null;
  let bestDelta = Infinity;

  for (const [a, b] of pairs) {
    const delta = Math.abs(dec - a / b);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = [a, b];
    }
  }

  if (best && bestDelta < 0.07) {
    const fraction = `${best[0]}⁄${best[1]}`;
    return whole > 0 ? `${whole} ${fraction}` : fraction;
  }

  return n >= 10 ? String(Math.round(n)) : parseFloat(n.toFixed(1)).toString();
}

async function doSearch() {
  const query = elements.searchInput.value.trim();
  if (!query) {
    elements.searchInput.focus();
    return;
  }

  setError("");
  setStatus(`Searching the web for "${query}" recipes…`, true);
  elements.searchBtn.disabled = true;
  elements.suggestions.style.display = "none";
  elements.content.innerHTML = "";
  scrollToMain();

  const prompt = `Search the web and find 4 different recipes for "${query}". Return ONLY a valid JSON array with no markdown or explanation:
[{"name":"...","source":"...","time":"...","difficulty":"Easy|Medium|Hard","servings":4,"description":"one sentence about this recipe"}]
Return exactly 4 items. Use real sources from the web search.`;

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        messages: [{ role: "user", content: prompt }]
      })
    });

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);

    const text = (data.content || []).filter((block) => block.type === "text").map((block) => block.text).join("");
    const clean = text.replace(/```json|```/g, "").trim();
    const match = clean.match(/\[[\s\S]*\]/);
    if (!match) throw new Error("Could not parse recipe list from response.");

    state.results = JSON.parse(match[0]);
    state.phase = "choose";
    renderChoose();
  } catch (error) {
    setError("Oops — " + error.message + ". Please try again.");
    elements.suggestions.style.display = "flex";
  } finally {
    setStatus("");
    elements.searchBtn.disabled = false;
  }
}

function renderChoose() {
  if (!state.results.length) {
    elements.content.innerHTML = `<div class="empty-state"><div class="empty-icon">🤷</div><div class="empty-title">No recipes found</div><div class="empty-sub">Try a different search term</div></div>`;
    return;
  }

  const cards = state.results.map((recipe, index) => {
    const difficultyClass = getDifficultyClass(recipe.difficulty);
    return `
      <div class="recipe-card" data-recipe-index="${index}">
        <div class="card-num">${index + 1}</div>
        <div class="card-title">${recipe.name}</div>
        <div class="card-desc">${recipe.description || ""}</div>
        <div class="card-tags">
          ${recipe.time ? `<span class="tag">${recipe.time}</span>` : ""}
          ${recipe.difficulty ? `<span class="tag ${difficultyClass}">${recipe.difficulty}</span>` : ""}
          ${recipe.servings ? `<span class="tag">Serves ${recipe.servings}</span>` : ""}
        </div>
        <div class="card-source">🔗 ${recipe.source || "Web"}</div>
      </div>`;
  }).join("");

  elements.content.innerHTML = `
    <div class="section-header">
      <div class="section-title">Choose a recipe</div>
      <span class="section-count">${state.results.length} results</span>
    </div>
    <div class="cards-grid">${cards}</div>`;
}

function selectRecipe(index) {
  state.selected = state.results[index];
  state.baseServings = parseInt(state.selected.servings, 10) || 4;
  state.servings = state.baseServings;
  state.phase = "servings";
  renderServings();
}

function renderServings() {
  elements.content.innerHTML = `
    <button class="back-link" type="button" data-action="back-results">← Back to results</button>
    <div class="serving-panel">
      <div class="serving-panel-title">How many people are you cooking for?</div>
      <div class="serving-panel-sub">Original recipe serves <strong>${state.baseServings}</strong> — adjust below and all ingredients will scale automatically.</div>
      <div class="serving-row">
        <div class="serving-label-group">
          <div class="serving-label">Servings</div>
          <div class="serving-note">Tap + or − to adjust</div>
        </div>
        <div class="counter">
          <button class="ctr-btn" type="button" data-action="decrease-servings">−</button>
          <div class="ctr-num" id="srvDisplay">${state.servings}</div>
          <button class="ctr-btn" type="button" data-action="increase-servings">+</button>
        </div>
      </div>
      <button class="get-recipe-btn" type="button" data-action="fetch-recipe">${getRecipeButtonText()}</button>
    </div>`;
}

function changeServings(delta) {
  state.servings = Math.max(1, state.servings + delta);
  const display = document.getElementById("srvDisplay");
  const button = document.querySelector(".get-recipe-btn");
  if (display) display.textContent = state.servings;
  if (button) button.textContent = getRecipeButtonText();
}

function getRecipeButtonText() {
  return `Get recipe for ${state.servings} ${state.servings === 1 ? "person" : "people"} →`;
}

function goBack() {
  state.phase = "choose";
  renderChoose();
}

async function fetchRecipe() {
  const recipeSelection = state.selected;
  setError("");
  setStatus(`Fetching the full recipe for "${recipeSelection.name}"…`, true);
  elements.content.innerHTML = "";
  scrollToMain();

  const prompt = `Search the web and get the complete recipe for "${recipeSelection.name}" from ${recipeSelection.source || "any reliable cooking site"}.

Return ONLY valid JSON (no markdown, no explanation):
{
  "name": "Full recipe name",
  "source": "Source site name",
  "time": "Total time",
  "difficulty": "Easy|Medium|Hard",
  "baseServings": ${state.baseServings},
  "ingredients": [
    {"name": "ingredient name", "amount": 2.5, "unit": "cup"}
  ],
  "steps": ["Full step 1...", "Full step 2..."]
}

Rules:
- amount must be a decimal number (use 0.5 not "1/2")
- unit: cup, tbsp, tsp, oz, lb, g, kg, ml, l, clove, piece, or "" for countable items
- Include ALL ingredients from the recipe
- Include ALL steps from the recipe`;

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1500,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        messages: [{ role: "user", content: prompt }]
      })
    });

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);

    const text = (data.content || []).filter((block) => block.type === "text").map((block) => block.text).join("");
    const clean = text.replace(/```json|```/g, "").trim();
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Could not parse recipe data.");

    state.recipe = JSON.parse(match[0]);
    state.phase = "view";
    renderRecipe();
  } catch (error) {
    setError("Could not load the full recipe: " + error.message);
    renderServings();
  } finally {
    setStatus("");
  }
}

function renderRecipe() {
  if (!state.recipe) return;

  const base = state.recipe.baseServings || state.baseServings || 4;
  const ratio = state.servings / base;

  const ingredientRows = (state.recipe.ingredients || []).map((ingredient) => {
    const raw = ingredient.amount * ratio;
    const precise = raw >= 20 ? Math.round(raw) : raw >= 4 ? Math.round(raw * 4) / 4 : Math.round(raw * 8) / 8;
    const display = frac(precise);
    return `
      <div class="ingredient-item">
        <span class="ing-name">${ingredient.name}</span>
        <span class="ing-qty">${display}${ingredient.unit ? " " + ingredient.unit : ""}</span>
      </div>`;
  }).join("");

  const stepItems = (state.recipe.steps || []).map((step, index) =>
    `<li class="step-item"><div class="step-num">${index + 1}</div><div>${step}</div></li>`
  ).join("");

  elements.content.innerHTML = `
    <button class="back-link" type="button" data-action="back-servings">← Adjust servings</button>
    <div class="recipe-hero">
      <div class="recipe-top">
        <div class="recipe-name">${state.recipe.name || state.selected.name}</div>
        <span class="servings-badge">Serves ${state.servings}</span>
      </div>
      <div class="recipe-meta-row">
        ${state.recipe.time ? `<span class="meta-chip">⏱ ${state.recipe.time}</span>` : ""}
        ${state.recipe.difficulty ? `<span class="meta-chip tag ${getDifficultyClass(state.recipe.difficulty)}">${state.recipe.difficulty}</span>` : ""}
        ${state.recipe.source ? `<span class="meta-chip">🔗 ${state.recipe.source}</span>` : ""}
        <span class="meta-chip">Scaled from ${base} servings</span>
      </div>
    </div>

    <div class="recipe-body">
      <div class="ingredients-panel">
        <div class="panel-title">
          Ingredients
          <span class="panel-title-note">for ${state.servings}</span>
        </div>
        ${ingredientRows || `<p style="font-size:14px;color:var(--text-muted)">No ingredients found.</p>`}
      </div>
      <div class="method-panel">
        <div class="panel-title">Method</div>
        <ol class="step-list">${stepItems || `<p style="font-size:14px;color:var(--text-muted)">No steps found.</p>`}</ol>
      </div>
    </div>

    <div style="margin-top:2.5rem;text-align:center;padding-bottom:1rem;">
      <button class="suggest-pill" type="button" data-action="reset">🔍 Search another recipe</button>
    </div>`;
}

function backToServings() {
  renderServings();
}

function resetAll() {
  state = {
    phase: "idle",
    results: [],
    selected: null,
    servings: 4,
    baseServings: 4,
    recipe: null
  };

  elements.content.innerHTML = "";
  elements.suggestions.style.display = "flex";
  elements.searchInput.value = "";
  elements.heroSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

function getDifficultyClass(difficulty) {
  if (difficulty === "Easy") return "easy";
  if (difficulty === "Hard") return "hard";
  return "medium";
}

init();
