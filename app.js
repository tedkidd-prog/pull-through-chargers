/* Pull-through EV fast chargers map */
(function () {
  "use strict";

  const COLORS = {
    tesla: "#b4232c",
    teslaSoon: "#b4232c",
    documented: "#c05609",
    pilot: "#0a7a84",
    rivian: "#2a6b3f",
    mdhd: "#6c6559"
  };

  const LAYERS = [
    { id: "tesla", label: "Tesla, open", on: true },
    { id: "teslaSoon", label: "Tesla, not yet open", on: false, hollow: true },
    { id: "documented", label: "Other network, documented", on: true },
    { id: "pilot", label: "Pilot / Flying J, candidate", on: false },
    { id: "rivian", label: "Rivian, candidate", on: false },
    { id: "mdhd", label: "AFDC medium/heavy-duty access (pull-through not stated)", on: false }
  ];

  const STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
    CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
    FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
    ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
    NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
  };

  const $ = (sel) => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function ptText(s) {
    return s.pullThrough == null ? "unknown" : String(s.pullThrough);
  }

  function kwText(s) {
    return s.kw ? s.kw + " kW" : "not listed";
  }

  function layerLabel(id) {
    const L = LAYERS.find((x) => x.id === id);
    return L ? L.label : id;
  }

  function haversineMi(aLat, aLon, bLat, bLon) {
    const R = 3958.8;
    const toR = Math.PI / 180;
    const dLat = (bLat - aLat) * toR;
    const dLon = (bLon - aLon) * toR;
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(aLat * toR) * Math.cos(bLat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function pinIcon(layer, hollow) {
    const color = COLORS[layer];
    const cls = hollow ? "pin hollow" : "pin";
    const style = hollow ? "border-color:" + color : "background:" + color;
    return L.divIcon({
      className: "pin-wrap",
      html: '<span class="' + cls + '" style="' + style + '"></span>',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -8]
    });
  }

  function popupHtml(s) {
    const title = s.name && s.name !== s.city + ", " + s.state ? s.name : s.network;
    const addr = [s.street, s.city, s.state, s.zip].filter(Boolean).join(", ");
    const stalls =
      ptText(s) + (s.stalls ? " of " + s.stalls + " stalls" : "");
    return (
      '<div class="popup">' +
      "<h3>" + esc(title) + "</h3>" +
      '<p class="addr">' + esc(addr) + "</p>" +
      "<dl>" +
      "<dt>Network</dt><dd>" + esc(s.network) + (s.status && s.status !== "Open" ? " · " + esc(s.status) : "") + "</dd>" +
      "<dt>Pull-through</dt><dd>" + esc(stalls) + "</dd>" +
      "<dt>Max power</dt><dd>" + esc(kwText(s)) + "</dd>" +
      "<dt>Evidence</dt><dd>" + esc(layerLabel(s.layer)) + "</dd>" +
      "</dl>" +
      (s.note ? '<p class="note">' + esc(s.note) + "</p>" : "") +
      '<p class="src">' + esc(s.source) + (s.asOf ? " · as of " + esc(s.asOf) : "") + "</p>" +
      "</div>"
    );
  }

  const state = {
    sites: [],
    layerOn: Object.fromEntries(LAYERS.map((ly) => [ly.id, ly.on])),
    map: null,
    clusters: {},
    markers: new Map(),
    built: {},
    activeId: null,
    listQuery: "",
    listState: "ALL",
    listSort: "state",
    listDir: "asc",
    listPage: 1,
    pageSize: 50,
    countSort: "stalls",
    countDir: "desc",
    here: null
  };

  function visibleSites() {
    return state.sites.filter((s) => state.layerOn[s.layer]);
  }

  function filteredList() {
    const q = state.listQuery.trim().toLowerCase();
    let rows = visibleSites();
    if (state.listState !== "ALL") rows = rows.filter((s) => s.state === state.listState);
    if (q) {
      rows = rows.filter((s) => {
        const blob = [s.city, s.street, s.name, s.network, s.state, s.zip, s.note].join(" ").toLowerCase();
        return blob.indexOf(q) !== -1;
      });
    }
    const key = state.listSort;
    const dir = state.listDir === "asc" ? 1 : -1;
    rows = rows.slice().sort((a, b) => {
      let cmp = 0;
      if (key === "stalls") {
        const av = a.pullThrough == null ? -1 : a.pullThrough;
        const bv = b.pullThrough == null ? -1 : b.pullThrough;
        cmp = av - bv;
      } else if (key === "kw") {
        cmp = (a.kw || 0) - (b.kw || 0);
      } else if (key === "network") {
        cmp = a.network.localeCompare(b.network) || a.state.localeCompare(b.state) || a.city.localeCompare(b.city);
      } else if (key === "distance" && state.here) {
        cmp =
          haversineMi(state.here.lat, state.here.lon, a.lat, a.lon) -
          haversineMi(state.here.lat, state.here.lon, b.lat, b.lon);
      } else {
        cmp = a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || a.street.localeCompare(b.street);
      }
      return cmp * dir || a.id - b.id;
    });
    return rows;
  }

  function stateCounts() {
    const map = {};
    Object.keys(STATES).forEach((st) => {
      map[st] = { state: st, tesla: 0, stalls: 0, soon: 0, documented: 0, pilot: 0, rivian: 0, mdhd: 0 };
    });
    state.sites.forEach((s) => {
      const r = map[s.state];
      if (!r) return;
      if (s.layer === "tesla") {
        r.tesla += 1;
        r.stalls += s.pullThrough || 0;
      } else if (s.layer === "teslaSoon") r.soon += 1;
      else if (s.layer === "documented") r.documented += 1;
      else if (s.layer === "pilot") r.pilot += 1;
      else if (s.layer === "rivian") r.rivian += 1;
      else r.mdhd += 1;
    });
    let rows = Object.keys(map).map((k) => map[k]);
    const key = state.countSort;
    const dir = state.countDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (key === "state") return a.state.localeCompare(b.state) * dir;
      return ((b[key] || 0) - (a[key] || 0)) * -dir || a.state.localeCompare(b.state);
    });
    return rows;
  }

  function renderMetrics() {
    const c = { tesla: 0, stalls: 0, soon: 0, documented: 0, pilot: 0, rivian: 0, mdhd: 0 };
    state.sites.forEach((s) => {
      if (s.layer === "tesla") {
        c.tesla += 1;
        c.stalls += s.pullThrough || 0;
      } else if (s.layer === "teslaSoon") c.soon += 1;
      else if (s.layer === "documented") c.documented += 1;
      else if (s.layer === "pilot") c.pilot += 1;
      else if (s.layer === "rivian") c.rivian += 1;
      else c.mdhd += 1;
    });
    const items = [
      [c.tesla, "Open Tesla sites with trailer-friendly stalls", c.stalls + " trailer-friendly stalls"],
      [c.soon, "Tesla sites coming", "planned, permitted or under construction"],
      [c.documented, "Other-network sites documented", "IONNA, Electrify America, Rivian, ChargePoint"],
      [c.pilot, "Pilot / Flying J candidates", "pull-through at some, not confirmed per site"],
      [c.rivian, "Rivian Adventure Network candidates", "many handle trailers, not confirmed per site"],
      [c.mdhd, "AFDC medium/heavy-duty sites", "off by default; pull-through not stated"]
    ];
    $("#metrics").innerHTML = items
      .map(function (it) {
        return (
          '<div class="metric"><b>' +
          it[0] +
          "</b><span>" +
          esc(it[1]) +
          "</span><span>" +
          esc(it[2]) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderLayers() {
    const box = $("#layers");
    box.innerHTML = LAYERS.map(function (ly) {
      return (
        '<label class="layer' +
        (state.layerOn[ly.id] ? "" : " off") +
        '"><input type="checkbox" data-layer="' +
        ly.id +
        '"' +
        (state.layerOn[ly.id] ? " checked" : "") +
        '> <span class="swatch' +
        (ly.hollow ? " hollow" : "") +
        '" style="background:' +
        COLORS[ly.id] +
        '"></span>' +
        esc(ly.label) +
        "</label>"
      );
    }).join("");
    box.querySelectorAll("input").forEach(function (inp) {
      inp.addEventListener("change", function () {
        const id = inp.getAttribute("data-layer");
        state.layerOn[id] = inp.checked;
        inp.closest(".layer").classList.toggle("off", !inp.checked);
        syncLayers();
        state.listPage = 1;
        renderList();
      });
    });
  }

  function renderStateFilter() {
    const sel = $("#state-filter");
    const cur = state.listState;
    const used = new Set(state.sites.map((s) => s.state));
    sel.innerHTML =
      '<option value="ALL">All states</option>' +
      Object.keys(STATES)
        .filter((st) => used.has(st))
        .map((st) => '<option value="' + st + '">' + st + " — " + esc(STATES[st]) + "</option>")
        .join("");
    sel.value = cur;
  }

  function renderCounts() {
    const rows = stateCounts();
    const headers = [
      ["state", "State", ""],
      ["tesla", "Tesla sites open", "num"],
      ["stalls", "Tesla trailer-friendly stalls", "num"],
      ["soon", "Tesla coming", "num"],
      ["documented", "Other documented", "num"],
      ["pilot", "Pilot candidates", "num"],
      ["rivian", "Rivian candidates", "num"],
      ["mdhd", "AFDC MD/HD (not pull-through)", "num"]
    ];
    const thead = headers
      .map(function (h) {
        const sort = state.countSort === h[0] ? (state.countDir === "asc" ? "ascending" : "descending") : "none";
        return (
          '<th class="sortable ' +
          h[2] +
          '" data-sort="' +
          h[0] +
          '" aria-sort="' +
          sort +
          '">' +
          esc(h[1]) +
          "</th>"
        );
      })
      .join("");
    const body = rows
      .map(function (r) {
        return (
          "<tr data-state=\"" +
          r.state +
          "\"><td>" +
          r.state +
          " " +
          esc(STATES[r.state] || "") +
          "</td><td class=\"num\">" +
          r.tesla +
          "</td><td class=\"num\">" +
          r.stalls +
          "</td><td class=\"num\">" +
          r.soon +
          "</td><td class=\"num\">" +
          r.documented +
          "</td><td class=\"num\">" +
          r.pilot +
          "</td><td class=\"num\">" +
          r.rivian +
          "</td><td class=\"num\">" +
          r.mdhd +
          "</td></tr>"
        );
      })
      .join("");
    $("#counts-table").innerHTML = "<thead><tr>" + thead + "</tr></thead><tbody>" + body + "</tbody>";
    $("#counts-table").querySelectorAll("th.sortable").forEach(function (th) {
      th.addEventListener("click", function () {
        const k = th.getAttribute("data-sort");
        if (state.countSort === k) state.countDir = state.countDir === "desc" ? "asc" : "desc";
        else {
          state.countSort = k;
          state.countDir = k === "state" ? "asc" : "desc";
        }
        renderCounts();
      });
    });
    $("#counts-table").querySelectorAll("tbody tr").forEach(function (tr) {
      tr.addEventListener("click", function () {
        const st = tr.getAttribute("data-state");
        state.listState = st;
        $("#state-filter").value = st;
        state.listPage = 1;
        renderList();
        zoomToSites(visibleSites().filter((s) => s.state === st));
        document.getElementById("list").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function renderList() {
    const rows = filteredList();
    const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    if (state.listPage > pages) state.listPage = pages;
    const start = 0;
    const shownCount = Math.min(rows.length, state.listPage * state.pageSize);
    const pageRows = rows.slice(0, shownCount);
    const showDist = state.here && state.listSort === "distance";

    const headers = [
      ["state", "State", ""],
      ["city", "City", ""],
      ["street", "Address", ""],
      ["network", "Network", ""],
      ["stalls", "Pull-through stalls", "num"],
      ["kw", "Max kW", "num"]
    ];
    if (showDist) headers.push(["distance", "Miles", "num"]);

    const thead = headers
      .map(function (h) {
        const sortKey = h[0] === "city" || h[0] === "street" ? "state" : h[0];
        const sort = state.listSort === sortKey || (sortKey === "state" && (h[0] === "city" || h[0] === "street") && state.listSort === "state")
          ? state.listDir === "asc" ? "ascending" : "descending"
          : "none";
        const aria = h[0] === "city" || h[0] === "street" ? "none" : sort;
        return (
          '<th class="sortable ' +
          h[2] +
          '" data-sort="' +
          (h[0] === "city" || h[0] === "street" ? "state" : h[0]) +
          '" aria-sort="' +
          aria +
          '">' +
          esc(h[1]) +
          "</th>"
        );
      })
      .join("");

    const body = pageRows.length
      ? pageRows
          .map(function (s) {
            const tag =
              s.layer === "teslaSoon"
                ? ' <span class="tag">' + esc(s.status) + "</span>"
                : s.layer === "pilot" || s.layer === "rivian" || s.layer === "mdhd"
                ? ' <span class="tag">candidate</span>'
                : "";
            const dist = state.here
              ? haversineMi(state.here.lat, state.here.lon, s.lat, s.lon).toFixed(0)
              : "";
            return (
              '<tr data-id="' +
              s.id +
              '"' +
              (state.activeId === s.id ? ' class="active"' : "") +
              "><td>" +
              s.state +
              "</td><td>" +
              esc(s.city) +
              "</td><td>" +
              esc(s.street) +
              (s.name ? ' <span class="muted">(' + esc(s.name) + ")</span>" : "") +
              "</td><td>" +
              esc(s.network) +
              tag +
              '</td><td class="num">' +
              esc(ptText(s)) +
              '</td><td class="num">' +
              (s.kw || "—") +
              "</td>" +
              (showDist ? '<td class="num">' + dist + "</td>" : "") +
              "</tr>"
            );
          })
          .join("")
      : '<tr><td colspan="7" class="empty">No sites match these filters.</td></tr>';

    $("#list-table").innerHTML = "<thead><tr>" + thead + "</tr></thead><tbody>" + body + "</tbody>";
    $("#list-table").querySelectorAll("th.sortable").forEach(function (th) {
      th.addEventListener("click", function () {
        const k = th.getAttribute("data-sort");
        if (state.listSort === k) state.listDir = state.listDir === "asc" ? "desc" : "asc";
        else {
          state.listSort = k;
          state.listDir = k === "state" || k === "network" ? "asc" : "desc";
        }
        state.listPage = 1;
        renderList();
      });
    });
    $("#list-table").querySelectorAll("tbody tr[data-id]").forEach(function (tr) {
      tr.addEventListener("click", function () {
        openSite(Number(tr.getAttribute("data-id")), true);
      });
    });

    const to = shownCount;
    $("#pager").innerHTML =
      "<span>Showing " + to + " of " + rows.length + " sites</span>" +
      (to < rows.length
        ? '<button type="button" class="secondary" id="more-rows">Show ' + Math.min(state.pageSize, rows.length - to) + " more</button>"
        : "");
    const more = $("#more-rows");
    if (more)
      more.addEventListener("click", function () {
        state.listPage += 1;
        renderList();
      });
  }

  function zoomToSites(sites) {
    if (!sites.length || !state.map) return;
    if (sites.length === 1) {
      state.map.setView([sites[0].lat, sites[0].lon], 11);
      return;
    }
    const b = L.latLngBounds(sites.map((s) => [s.lat, s.lon]));
    state.map.fitBounds(b.pad(0.12), { maxZoom: 10 });
  }

  function openSite(id, fly) {
    const s = state.sites.find((x) => x.id === id);
    if (!s) return;
    if (!state.layerOn[s.layer]) {
      state.layerOn[s.layer] = true;
      const inp = document.querySelector('input[data-layer="' + s.layer + '"]');
      if (inp) {
        inp.checked = true;
        inp.closest(".layer").classList.remove("off");
      }
      syncLayers();
    }
    state.activeId = id;
    const marker = state.markers.get(id);
    if (marker && fly) {
      const z = Math.max(state.map.getZoom(), 11);
      state.map.setView([s.lat, s.lon], z);
      state.clusters[s.layer].zoomToShowLayer(marker, function () {
        marker.openPopup();
      });
    }
    renderList();
    const row = document.querySelector('#list-table tr[data-id="' + id + '"]');
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  // Fallback so the map still works (without clustering) if the cluster plugin is unavailable.
  function plainGroup() {
    const g = L.layerGroup();
    g.addLayers = function (ms) { ms.forEach(function (m) { g.addLayer(m); }); };
    g.zoomToShowLayer = function (m, cb) { cb(); };
    return g;
  }

  function ensureLayer(id) {
    if (state.built[id]) return;
    state.built[id] = true;
    const group = state.clusters[id];
    const batch = [];
    state.sites.forEach(function (s) {
      if (s.layer !== id) return;
      const hollow = s.layer === "teslaSoon";
      const m = L.marker([s.lat, s.lon], {
        icon: pinIcon(s.layer, hollow),
        title: (s.name || s.city) + ", " + s.state,
        keyboard: true
      });
      m.bindPopup(function () { return popupHtml(s); }, { maxWidth: 320 });
      m.on("click", function () {
        state.activeId = s.id;
        renderList();
      });
      state.markers.set(s.id, m);
      batch.push(m);
    });
    group.addLayers(batch);
  }

  function syncLayers() {
    LAYERS.forEach(function (ly) {
      const g = state.clusters[ly.id];
      if (!g) return;
      if (state.layerOn[ly.id]) {
        ensureLayer(ly.id);
        if (!state.map.hasLayer(g)) state.map.addLayer(g);
      } else if (state.map.hasLayer(g)) {
        state.map.removeLayer(g);
      }
    });
  }

  function initMap() {
    const map = L.map("map", { scrollWheelZoom: true, worldCopyJump: true, tap: false }).setView([39.8, -96.5], 4);
    state.map = map;
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19
    }).addTo(map);

    LAYERS.forEach(function (ly) {
      state.clusters[ly.id] = (typeof L.markerClusterGroup === "function" ? L.markerClusterGroup : plainGroup)({
        showCoverageOnHover: false,
        maxClusterRadius: 48,
        spiderfyOnMaxZoom: true,
        disableClusteringAtZoom: 12,
        chunkedLoading: true
      });
    });

    syncLayers();
    setTimeout(function () {
      map.invalidateSize();
    }, 200);
  }

  function nearMe() {
    if (!navigator.geolocation) {
      alert("This browser does not provide a location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        state.here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        state.listSort = "distance";
        state.listDir = "asc";
        state.listPage = 1;
        renderList();
        const nearby = visibleSites().slice().sort(function (a, b) {
          return (
            haversineMi(state.here.lat, state.here.lon, a.lat, a.lon) -
            haversineMi(state.here.lat, state.here.lon, b.lat, b.lon)
          );
        });
        if (nearby[0]) {
          state.map.setView([state.here.lat, state.here.lon], 8);
        }
      },
      function () {
        alert("Could not read your location. You can still search or filter by state.");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  }

  function resetView() {
    state.map.setView([39.8, -96.5], 4);
    state.listState = "ALL";
    $("#state-filter").value = "ALL";
    state.listQuery = "";
    $("#q").value = "";
    state.listPage = 1;
    renderList();
  }

  function bindUi() {
    $("#q").addEventListener("input", function (e) {
      state.listQuery = e.target.value;
      state.listPage = 1;
      renderList();
    });
    $("#q").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        const rows = filteredList();
        if (rows.length === 1) openSite(rows[0].id, true);
        else if (rows.length) zoomToSites(rows);
      }
    });
    $("#state-filter").addEventListener("change", function (e) {
      state.listState = e.target.value;
      state.listPage = 1;
      renderList();
      if (state.listState !== "ALL") {
        zoomToSites(visibleSites().filter((s) => s.state === state.listState));
      }
    });
    $("#near-me").addEventListener("click", nearMe);
    $("#reset-view").addEventListener("click", resetView);
  }

  function showError(msg) {
    const el = $("#load-error");
    el.hidden = false;
    el.textContent = msg;
  }

  function expand(data) {
    const cols = data.cols, d = data.dict;
    return data.rows.map(function (r, i) {
      const o = { id: i };
      for (let k = 0; k < cols.length; k++) {
        const c = cols[k];
        let v = r[k];
        if (d[c]) v = v < 0 ? null : d[c][v];
        o[c] = v;
      }
      if (o.note == null) o.note = "";
      if (o.asOf == null) o.asOf = "";
      return o;
    });
  }

  function loadBadge() {
    const img = document.querySelector("img[data-src]");
    if (!img) return;
    const go = function () { img.src = img.getAttribute("data-src"); };
    if (document.readyState === "complete") setTimeout(go, 1500);
    else window.addEventListener("load", function () { setTimeout(go, 1500); });
  }

  fetch("data.json")
    .then(function (res) {
      if (!res.ok) throw new Error("Could not load data.json (" + res.status + ")");
      return res.json();
    })
    .then(function (data) {
      state.sites = expand(data);
      renderMetrics();
      renderLayers();
      renderStateFilter();
      initMap();
      renderCounts();
      renderList();
      bindUi();
      loadBadge();
    })
    .catch(function (err) {
      showError(
        "The charger list did not load. If you opened this file directly, serve the folder over HTTP instead (for example: python3 -m http.server). " +
          (err && err.message ? err.message : "")
      );
    });
})();
