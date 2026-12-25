import { openDocument } from "./document.js";
import { mountPages } from "./pages.js";
import { pageNumber } from "./reader.js";
import { translations } from "./translations.js";

const paths = {
  previous: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  back: "m6 15 6-6 6 6",
  forward: "m6 9 6 6 6-6",
  zoomIn: "M5 12h14M12 5v14",
  zoomOut: "M5 12h14",
  zoom: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6",
  find: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  width: "M3 5v14M21 5v14M6 12h12M9 9l-3 3 3 3M15 9l3 3-3 3",
  fit: "M6 3h12v18H6zM9 7h6M9 11h6",
  close: "m6 6 12 12M6 18 18 6",
};
const id = "kandev-plugin-pdf";
window.registerKandevPlugin(id, {
  initialize(registry, host) {
    if (!registry.registerFileViewer) throw Error("file_viewer_host_required");
    registry.registerTranslations(translations);
    const {
      createElement: h,
      useState,
      useRef,
      useEffect,
      useLayoutEffect,
    } = host.React;
    const { Button, Input } = host.ui;

    function Viewer({ file, readBytes }) {
      const { t } = host.i18n.useTranslation();
      const root = useRef(),
        view = useRef(),
        reader = useRef(),
        trigger = useRef();
      const [state, set] = host.React.useReducer((s, v) => ({ ...s, ...v }), {
        status: "loading",
        page: 1,
        percent: 100,
      });
      const [tool, show] = useState(null),
        [draft, edit] = useState(null),
        [invalid, warn] = useState(false);
      const [query, change] = useState(""),
        [index, select] = useState(0),
        [small, narrow] = useState(false);
      const { isMobile } = host.useResponsiveBreakpoint();
      const compact = small || isMobile;
      const { status, page, count, percent, result, mode } = state;
      const hits = result?.hits ?? [];
      useEffect(() => {
        const controller = new AbortController(),
          { signal } = controller;
        function fail(e) {
          if (signal.aborted) return;
          controller.abort();
          set({
            status: ["timeout", "unavailable", "limit", "password"].includes(
              e.message,
            )
              ? e.message
              : "damaged",
          });
        }
        const observer = new ResizeObserver(([entry]) =>
          narrow(entry.contentRect.width < 490),
        );
        observer.observe(root.current);
        const base = new URL("/api/plugins/" + id + "/ui/ui/", location.origin);
        openDocument(file, readBytes, signal, base)
          .then(async (doc) => {
            reader.current = await mountPages(
              doc,
              view.current,
              signal,
              set,
              fail,
            );
            if (!signal.aborted) set({ count: doc.count, status: "ready" });
          })
          .catch(fail);
        return () => {
          observer.disconnect();
          controller.abort();
        };
      }, [file.generation]);
      useEffect(() => {
        const q = query.trim();
        set({ result: q ? { status: "searching", hits: [] } : null });
        select(0);
        reader.current?.find("");
        if (!q) return;
        const timer = setTimeout(() => reader.current?.find(q), 150);
        return () => clearTimeout(timer);
      }, [query]);
      useEffect(() => {
        if (hits[index]) reader.current.reveal(hits[index]);
      }, [result, index]);
      useLayoutEffect(() => {
        if (tool)
          root.current
            .querySelector(
              tool === "find" ? ".pdf-query" : "button[data-pdf=zoomOut]",
            )
            ?.focus();
        else if (trigger.current) {
          root.current
            .querySelector('[data-pdf="' + trigger.current + '"]')
            ?.focus();
          trigger.current = null;
        }
      }, [tool]);
      const close = () => {
        show(null);
        change("");
      };
      const open = (name) => {
        trigger.current = name;
        show(name);
      };
      const step = (delta) => {
        if (hits.length) select((i) => (i + delta + hits.length) % hits.length);
      };
      function button(name, onClick, disabled = false, pressed) {
        return h(
          Button,
          {
            key: name,
            type: "button",
            variant: "ghost",
            className: "pdf-btn",
            title: t(name),
            "aria-label": t(name),
            "data-pdf": name,
            "aria-pressed": pressed,
            disabled,
            onClick,
          },
          h(
            "svg",
            {
              width: 17,
              height: 17,
              viewBox: "0 0 24 24",
              stroke: "currentColor",
              strokeWidth: 1.75,
              strokeLinecap: "round",
              strokeLinejoin: "round",
              fill: "none",
              "aria-hidden": true,
            },
            h("path", { d: paths[name] }),
          ),
        );
      }
      const zoom = () => [
        button("zoomOut", () => reader.current.zoom(0.8), percent <= 5),
        h("span", { key: "scale", className: "pdf-scale" }, percent + "%"),
        button("zoomIn", () => reader.current.zoom(1.25), percent >= 800),
        button(
          "width",
          () => reader.current.zoom("width"),
          false,
          mode === "width",
        ),
        button(
          "fit",
          () => reader.current.zoom("page"),
          false,
          mode === "page",
        ),
      ];
      function commit(value) {
        const target = pageNumber(value, count);
        warn(!target);
        edit(null);
        if (target) reader.current.jump(target);
      }
      function controls() {
        if (tool === "find")
          return h(
            host.React.Fragment,
            null,
            !compact && navigation(),
            h(
              "div",
              {
                className: "pdf-bar pdf-search",
                role: "search",
                "aria-label": t("find"),
              },
              h(Input, {
                className: "pdf-query",
                "aria-label": t("find"),
                placeholder: t("find"),
                maxLength: 256,
                value: query,
                onChange: (e) => change(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
                },
              }),
              button("back", () => step(-1), !hits.length),
              button("forward", () => step(1), !hits.length),
              button("close", close),
              h(
                "span",
                { role: "status" },
                result
                  ? t(result.status, {
                      values: { index: index + 1, total: hits.length },
                    })
                  : "",
              ),
            ),
          );
        if (tool === "zoom")
          return h(
            "div",
            { className: "pdf-bar", role: "group", "aria-label": t("zoom") },
            zoom(),
            button("close", close),
          );
        return navigation();
      }
      function navigation() {
        return h(
          "div",
          { className: "pdf-bar", role: "group", "aria-label": t("page") },
          button("previous", () => reader.current.jump(page - 1), page <= 1),
          h(Input, {
            className: "pdf-page",
            inputMode: "numeric",
            maxLength: 4,
            "aria-label": t("page"),
            "aria-invalid": invalid,
            value: draft ?? String(page),
            onFocus: (e) => e.target.select(),
            onChange: (e) => {
              edit(e.target.value);
              warn(false);
            },
            onBlur: (e) => {
              if (draft !== null) commit(e.target.value);
            },
            onKeyDown: (e) => {
              if (e.key === "Enter") e.target.blur();
              if (e.key === "Escape") {
                edit(null);
                warn(false);
              }
            },
          }),
          h("span", { className: "pdf-total" }, "/ " + count),
          button("next", () => reader.current.jump(page + 1), page >= count),
          compact ? button("zoom", () => open("zoom")) : zoom(),
          button(
            "find",
            () => (tool === "find" ? close() : open("find")),
            false,
            tool === "find",
          ),
          invalid &&
            h(
              "span",
              { role: "alert" },
              t("range", { values: { total: count } }),
            ),
        );
      }
      return h(
        "section",
        {
          className: "pdf-reader",
          "data-compact": compact,
          ref: root,
          onKeyDown: (e) => {
            if (tool && e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          },
        },
        status === "ready"
          ? controls()
          : h(
              "p",
              { role: status === "loading" ? "status" : "alert" },
              t(status),
            ),
        h("div", {
          className: "pdf-view",
          ref: view,
          tabIndex: 0,
          role: "region",
          "aria-label": file.name,
          hidden: status !== "ready" && status !== "loading",
        }),
      );
    }
    registry.registerFileViewer({
      id: "pdf",
      Component: (props) => h(Viewer, { ...props, key: props.file.generation }),
    });
  },
});
