export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = String(text);
  }
  return node;
}

export function button(label, activate, options = {}) {
  const node = element("button", options.style ?? "button", label);
  node.type = "button";
  node.disabled = Boolean(options.disabled);
  if (options.title) {
    node.title = options.title;
  }
  if (options.id) {
    node.id = options.id;
  }
  node.addEventListener("click", activate);
  return node;
}

export function select(label, values, current, change) {
  const wrapper = element("label", "field");
  wrapper.append(element("span", "field-name", label));
  const control = element("select");
  for (const option of values) {
    const [value, name] = Array.isArray(option) ? option : [option, option];
    const item = element("option", null, name);
    item.value = value;
    item.selected = value === current;
    control.append(item);
  }
  control.addEventListener("change", () => change(control.value));
  wrapper.append(control);
  return wrapper;
}

export function search(label, value, change) {
  const form = element("form", "search");
  const wrapper = element("label", "field");
  wrapper.append(element("span", "field-name", label));
  const input = element("input");
  input.type = "search";
  input.value = value;
  const submit = element("button", "button", "Find");
  submit.type = "submit";
  wrapper.append(input);
  form.append(wrapper, submit);
  form.addEventListener("submit", event => {
    event.preventDefault();
    change(input.value);
  });
  return form;
}

export function section(title, subtitle) {
  const box = element("section", "panel");
  const heading = element("header", "section-header");
  heading.append(element("h2", null, title));
  if (subtitle) {
    heading.append(element("p", "subtle", subtitle));
  }
  box.append(heading);
  return box;
}

export function table(headings, rows, empty = "No matching records.") {
  if (!rows.length) {
    return element("p", "empty", empty);
  }
  const scroll = element("div", "table-scroll");
  const grid = element("table");
  const header = grid.createTHead().insertRow();
  for (const label of headings) {
    const cell = element("th", null, label);
    cell.scope = "col";
    header.append(cell);
  }
  const body = grid.createTBody();
  for (const fields of rows) {
    const row = body.insertRow();
    for (const value of fields) {
      const cell = row.insertCell();
      if (value instanceof Node) {
        cell.append(value);
      } else {
        cell.textContent = value == null ? "—" : String(value);
      }
    }
  }
  scroll.append(grid);
  return scroll;
}

export function badge(text, state = "") {
  return element("span", "badge " + state, text);
}

export function facts(values) {
  const list = element("dl", "facts");
  for (const [label, value] of values) {
    const pair = element("div");
    pair.append(element("dt", null, label), element("dd", null, value ?? "—"));
    list.append(pair);
  }
  return list;
}

export function metric(value, label) {
  const cell = element("div", "metric");
  cell.append(element("strong", null, value), element("span", null, label));
  return cell;
}

export function bytes(value) {
  if (value == null) {
    return "—";
  }
  return value.toLocaleString("en-US") + " B";
}

export function pager(page, pages, activate) {
  const bar = element("div", "pager");
  bar.append(
    button("Previous", () => activate(page - 1), { disabled: page === 0 }),
    element("span", "subtle", "Page " + (page + 1) + " of " + pages),
    button("Next", () => activate(page + 1), { disabled: page + 1 >= pages })
  );
  return bar;
}

export function checkbox(label, checked, toggle) {
  const wrapper = element("label", "choice");
  const node = element("input");
  node.type = "checkbox";
  node.checked = checked;
  node.addEventListener("change", () => toggle(node.checked));
  wrapper.append(node, element("span", null, label));
  return wrapper;
}

export function filePicker(label, process) {
  const wrapper = element("label", "button picker");
  const input = element("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => {
    const file = input.files[0];
    if (file) {
      process(file);
    }
    input.value = "";
  });
  wrapper.append(element("span", null, label), input);
  return wrapper;
}

export function saveJson(text, name) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
