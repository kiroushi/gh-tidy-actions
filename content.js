(() => {
  "use strict";

  const CATEGORY_REGEX = /^\d*\.?\s*\[([^\]]+)\]/;
  const STORAGE_KEY_PREFIX = "ghta-collapsed:";
  const FAVORITES_KEY_PREFIX = "ghta-favorites:";
  const CACHE_KEY_PREFIX = "ghta-cache:";
  let running = false;

  // Clear workflow cache on hard page load — cache is only for SPA navigations
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(CACHE_KEY_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch { /* ignore */ }

  function getRepo() {
    return location.pathname.split("/").slice(1, 3).join("/");
  }

  function getStorageKey(category) {
    return `${STORAGE_KEY_PREFIX}${getRepo()}:${category}`;
  }

  function isCollapsed(category) {
    return localStorage.getItem(getStorageKey(category)) !== "open";
  }

  function setCollapsed(category, collapsed) {
    localStorage.setItem(getStorageKey(category), collapsed ? "closed" : "open");
  }

  function getFavorites() {
    try {
      return JSON.parse(localStorage.getItem(`${FAVORITES_KEY_PREFIX}${getRepo()}`)) || [];
    } catch { return []; }
  }

  function setFavorites(ids) {
    localStorage.setItem(`${FAVORITES_KEY_PREFIX}${getRepo()}`, JSON.stringify(ids));
  }

  function isFavorite(itemId) {
    return getFavorites().includes(itemId);
  }

  function toggleFavorite(itemId) {
    const favs = getFavorites();
    const idx = favs.indexOf(itemId);
    if (idx >= 0) {
      favs.splice(idx, 1);
    } else {
      favs.push(itemId);
    }
    setFavorites(favs);
    return idx < 0;
  }

  function getCacheKey() {
    return `${CACHE_KEY_PREFIX}${getRepo()}`;
  }

  function getCachedWorkflows() {
    try {
      return JSON.parse(sessionStorage.getItem(getCacheKey()));
    } catch { return null; }
  }

  function cacheWorkflows(items) {
    const data = items.map((li) => li.outerHTML);
    try {
      sessionStorage.setItem(getCacheKey(), JSON.stringify(data));
    } catch { /* sessionStorage full, ignore */ }
  }

  // Fetch all workflow pages from the partial endpoint
  async function fetchAllWorkflows() {
    const repo = getRepo();
    const baseUrl = `/${repo}/actions/workflows_partial?query=`;
    const allItems = [];
    let page = 1;

    while (true) {
      const resp = await fetch(`${baseUrl}&page=${page}`, { credentials: "same-origin" });
      const html = await resp.text();
      const frag = document.createElement("div");
      frag.innerHTML = html;
      const items = frag.querySelectorAll('li[data-test-selector="workflow-rendered"]');
      if (items.length === 0) break;
      for (const item of items) allItems.push(item);
      page++;
    }

    return allItems;
  }

  function createStarSVG(filled) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", filled ? "currentColor" : "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.75.75 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z");
    svg.appendChild(path);
    return svg;
  }

  function createStarButton(li, itemId, onToggle) {
    const btn = document.createElement("button");
    btn.className = "af-star-button";
    const fav = isFavorite(itemId);
    btn.classList.toggle("af-starred", fav);
    btn.title = fav ? "Remove from favorites" : "Add to favorites";
    btn.appendChild(createStarSVG(fav));

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nowFav = toggleFavorite(itemId);
      btn.classList.toggle("af-starred", nowFav);
      btn.title = nowFav ? "Remove from favorites" : "Add to favorites";
      btn.innerHTML = "";
      btn.appendChild(createStarSVG(nowFav));
      onToggle();
    });

    return btn;
  }

  function parseCategory(name) {
    const m = name.match(CATEGORY_REGEX);
    return m ? m[1].trim() : null;
  }

  function createChevronSVG() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "currentColor");
    svg.classList.add("af-group-header-chevron");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M12.78 5.22a.749.749 0 0 1 0 1.06l-4.25 4.25a.749.749 0 0 1-1.06 0L3.22 6.28a.749.749 0 1 1 1.06-1.06L8 8.939l3.72-3.719a.749.749 0 0 1 1.06 0Z");
    svg.appendChild(path);
    return svg;
  }

  function showSkeleton(ul) {
    const skeleton = document.createElement("div");
    skeleton.className = "af-skeleton";
    for (let i = 0; i < 6; i++) {
      const row = document.createElement("div");
      row.className = "af-skeleton-row";
      skeleton.appendChild(row);
    }
    ul.parentNode.insertBefore(skeleton, ul);
    return skeleton;
  }

  // Extract management section (divider + items after it) from the ul
  function extractManagementItems(ul) {
    const items = [];
    let pastDivider = false;
    for (const child of Array.from(ul.children)) {
      if (child.classList && child.classList.contains("ActionList-sectionDivider")) {
        pastDivider = true;
        items.push(child);
        continue;
      }
      if (pastDivider) {
        items.push(child);
      }
    }
    return items;
  }

  function buildGroupedUI(ul) {
    const allItems = Array.from(ul.querySelectorAll('li[data-test-selector="workflow-rendered"]'));

    // Fix active state based on current URL
    const currentPath = location.pathname;
    for (const li of allItems) {
      const link = li.querySelector("a.ActionListContent");
      const isActive = link && currentPath.startsWith(link.getAttribute("href"));
      li.classList.toggle("ActionListItem--navActive", isActive);
    }

    // Preserve management section
    const managementItems = extractManagementItems(ul);

    // Categorize workflows
    const groups = new Map();
    const uncategorized = [];

    for (const li of allItems) {
      const labelEl = li.querySelector(".ActionListItem-label");
      if (!labelEl) {
        uncategorized.push(li);
        continue;
      }
      const fullName = labelEl.textContent.trim();
      const category = parseCategory(fullName);
      if (category) {
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(li);
      } else {
        uncategorized.push(li);
      }
    }

    const sortedGroups = Array.from(groups.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );

    // Clear and rebuild
    ul.innerHTML = "";

    // Search input
    const searchWrapper = document.createElement("li");
    searchWrapper.className = "af-search";
    searchWrapper.setAttribute("role", "none");
    const searchContainer = document.createElement("div");
    searchContainer.className = "af-search-container";
    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.placeholder = "Filter workflows\u2026";
    searchInput.className = "af-search-input";
    searchContainer.appendChild(searchInput);
    const clearBtn = document.createElement("button");
    clearBtn.className = "af-search-clear";
    clearBtn.setAttribute("aria-label", "Clear filter");
    clearBtn.innerHTML = '<svg aria-hidden="true" height="16" viewBox="0 0 16 16" width="16" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>';
    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      searchInput.dispatchEvent(new Event("input"));
      searchInput.focus();
    });
    searchContainer.appendChild(clearBtn);
    searchWrapper.appendChild(searchContainer);
    ul.appendChild(searchWrapper);

    // Favorites section
    const favsHeaderLi = document.createElement("li");
    favsHeaderLi.className = "af-group-header af-favorites-header";
    favsHeaderLi.setAttribute("role", "none");
    favsHeaderLi.appendChild(createChevronSVG());
    const favsLabel = document.createElement("span");
    favsLabel.className = "af-group-header-label";
    favsLabel.textContent = "Favorites";
    favsHeaderLi.appendChild(favsLabel);
    const favsCount = document.createElement("span");
    favsCount.className = "af-group-header-count";
    favsHeaderLi.appendChild(favsCount);

    const favsContainer = document.createElement("li");
    favsContainer.className = "af-group-items";
    favsContainer.setAttribute("role", "none");

    ul.appendChild(favsHeaderLi);
    ul.appendChild(favsContainer);

    favsHeaderLi.addEventListener("click", () => {
      const nowCollapsed = !favsHeaderLi.classList.contains("af-collapsed");
      favsHeaderLi.classList.toggle("af-collapsed", nowCollapsed);
      favsContainer.classList.toggle("af-hidden", nowCollapsed);
      setCollapsed("__favorites__", nowCollapsed);
    });

    // Build category groups
    const groupEls = [];

    for (const [category, items] of sortedGroups) {
      const { header, container } = createGroup(category, items, refreshFavorites);
      ul.appendChild(header);
      ul.appendChild(container);
      groupEls.push({ category, header, container, items });
    }

    if (uncategorized.length > 0) {
      const { header, container } = createGroup("Other", uncategorized, refreshFavorites);
      ul.appendChild(header);
      ul.appendChild(container);
      groupEls.push({ category: "Other", header, container, items: uncategorized });
    }

    // Re-add management section (skip duplicate dividers)
    let dividerAdded = false;
    for (const el of managementItems) {
      if (el.classList.contains("ActionList-sectionDivider")) {
        if (dividerAdded) continue;
        dividerAdded = true;
      }
      ul.appendChild(el);
    }

    // Favorites logic
    const allItemMap = new Map();
    for (const li of allItems) {
      const id = li.getAttribute("data-item-id");
      if (id) allItemMap.set(id, li);
    }

    function refreshFavorites() {
      const favIds = getFavorites();
      favsContainer.innerHTML = "";

      for (const id of favIds) {
        const original = allItemMap.get(id);
        if (!original) continue;
        const clone = original.cloneNode(true);
        clone.classList.add("af-favorite-item");
        const starBtn = clone.querySelector(".af-star-button");
        if (starBtn) starBtn.remove();
        favsContainer.appendChild(clone);
      }

      const hasFavs = favIds.length > 0;
      favsHeaderLi.style.display = hasFavs ? "" : "none";
      favsContainer.style.display = hasFavs ? "" : "none";
      favsCount.textContent = favIds.length;

      for (const [id, li] of allItemMap) {
        const btn = li.querySelector(".af-star-button");
        if (btn) {
          const fav = isFavorite(id);
          btn.classList.toggle("af-starred", fav);
          btn.title = fav ? "Remove from favorites" : "Add to favorites";
          btn.innerHTML = "";
          btn.appendChild(createStarSVG(fav));
        }
      }
    }

    refreshFavorites();

    // Search behavior
    searchInput.addEventListener("input", () => {
      const query = searchInput.value.toLowerCase().trim();

      if (query) {
        let anyFavVisible = false;
        for (const li of favsContainer.children) {
          const label = li.querySelector(".ActionListItem-label");
          const name = label ? label.textContent.trim().toLowerCase() : "";
          const visible = name.includes(query);
          li.style.display = visible ? "" : "none";
          if (visible) anyFavVisible = true;
        }
        favsHeaderLi.style.display = anyFavVisible ? "" : "none";
        favsContainer.style.display = anyFavVisible ? "" : "none";
      } else {
        refreshFavorites();
      }

      for (const g of groupEls) {
        let anyVisible = false;
        for (const li of g.items) {
          const label = li.querySelector(".ActionListItem-label");
          const name = label ? label.textContent.trim().toLowerCase() : "";
          const visible = !query || name.includes(query);
          li.style.display = visible ? "" : "none";
          if (visible) anyVisible = true;
        }
        g.header.style.display = anyVisible ? "" : "none";
        g.container.style.display = anyVisible ? "" : "none";
        if (query && anyVisible) {
          g.header.classList.remove("af-collapsed");
          g.container.classList.remove("af-hidden");
        } else if (!query) {
          const collapsed = isCollapsed(g.category);
          g.header.classList.toggle("af-collapsed", collapsed);
          g.container.classList.toggle("af-hidden", collapsed);
        }
      }
    });
  }

  function createGroup(category, items, onFavoriteToggle) {
    const collapsed = isCollapsed(category);

    const header = document.createElement("li");
    header.className = "af-group-header" + (collapsed ? " af-collapsed" : "");
    header.setAttribute("role", "none");
    header.appendChild(createChevronSVG());

    const label = document.createElement("span");
    label.className = "af-group-header-label";
    label.textContent = category;
    header.appendChild(label);

    const count = document.createElement("span");
    count.className = "af-group-header-count";
    count.textContent = items.length;
    header.appendChild(count);

    const container = document.createElement("li");
    container.className = "af-group-items" + (collapsed ? " af-hidden" : "");
    container.setAttribute("role", "none");

    for (const li of items) {
      const pinBtn = li.querySelector(".actions-pin-button");
      if (pinBtn) pinBtn.remove();
      const tooltip = li.querySelector("tool-tip");
      if (tooltip) tooltip.remove();

      const itemId = li.getAttribute("data-item-id");
      if (itemId) {
        const starBtn = createStarButton(li, itemId, onFavoriteToggle);
        li.appendChild(starBtn);
      }

      container.appendChild(li);
    }

    header.addEventListener("click", () => {
      const nowCollapsed = !header.classList.contains("af-collapsed");
      header.classList.toggle("af-collapsed", nowCollapsed);
      container.classList.toggle("af-hidden", nowCollapsed);
      setCollapsed(category, nowCollapsed);
    });

    return { header, container };
  }

  function addRefreshButton(workflowList, ul) {
    const heading = workflowList.closest("nav-list, .ActionList")?.parentElement?.querySelector("h2, .ActionList-sectionDivider--title")
      || workflowList.parentElement?.querySelector("h2");

    const target = heading
      || (() => {
        const headers = workflowList.closest("nav-list")?.querySelectorAll("h2, [data-view-component]") || [];
        for (const h of headers) {
          if (h.textContent.trim() === "Actions") return h;
        }
        let el = workflowList.parentElement;
        while (el) {
          const h = el.querySelector("h2");
          if (h) return h;
          el = el.parentElement;
        }
        return null;
      })();

    if (!target || target.querySelector(".af-refresh-button")) return;

    target.style.display = "flex";
    target.style.alignItems = "center";

    const btn = document.createElement("button");
    btn.className = "af-refresh-button";
    btn.title = "Refresh workflow list";
    btn.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.07-1.07A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.07 1.07A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z"></path></svg>';

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await processWorkflows(ul, true);
    });

    target.appendChild(btn);
  }

  // Single entry point for loading workflows: handles first load, cache restore, and refresh
  async function processWorkflows(ul, forceRefresh = false) {
    if (running) return;
    running = true;
    observer.disconnect();

    // Preserve management section
    const managementItems = extractManagementItems(ul);

    // Clear cache on refresh
    if (forceRefresh) sessionStorage.removeItem(getCacheKey());

    const cached = !forceRefresh && getCachedWorkflows();

    // Show skeleton when fetching (not when restoring from cache)
    let skeleton = null;
    if (!cached) {
      ul.innerHTML = "";
      skeleton = showSkeleton(ul);
    }

    try {
      ul.dataset.afProcessed = "true";

      if (cached) {
        // Restore from cache
        const toRemove = ul.querySelectorAll(
          'li[data-test-selector="workflow-rendered"], li[data-item-id="all_workflows"], [data-target="nav-list-group.showMoreItem"]'
        );
        toRemove.forEach((el) => el.remove());

        const divider = ul.querySelector("li.ActionList-sectionDivider");
        for (const html of cached) {
          const tmp = document.createElement("div");
          tmp.innerHTML = html;
          const li = tmp.firstElementChild;
          if (li) {
            if (divider) {
              ul.insertBefore(li, divider);
            } else {
              ul.appendChild(li);
            }
          }
        }
      } else {
        // Fetch all pages
        const items = await fetchAllWorkflows();
        for (const item of items) ul.appendChild(item);
        for (const el of managementItems) ul.appendChild(el);

        // Cache for SPA navigations
        const allItems = Array.from(ul.querySelectorAll('li[data-test-selector="workflow-rendered"]'));
        cacheWorkflows(allItems);
      }

      buildGroupedUI(ul);
    } catch (e) {
      console.error("[GH Tidy Actions] Error processing workflows:", e);
    } finally {
      if (skeleton) skeleton.remove();
      running = false;
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  async function init() {
    if (running) return;

    const workflowList = document.querySelector("actions-workflow-list");
    if (!workflowList) return;

    const ul = workflowList.querySelector("ul.ActionListWrap");
    if (!ul) return;

    if (ul.dataset.afProcessed) return;

    await processWorkflows(ul, false);
    addRefreshButton(workflowList, ul);
  }

  // Handle GitHub SPA navigation (turbo-frame)
  const observer = new MutationObserver(() => {
    if (!running && !document.querySelector("ul.ActionListWrap[data-af-processed]")) {
      init();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      observer.observe(document.body, { childList: true, subtree: true });
      init();
    });
  } else {
    observer.observe(document.body, { childList: true, subtree: true });
    init();
  }
})();
