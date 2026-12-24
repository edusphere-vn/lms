// The class photos of a list of classes on one screen, so the admin checks a day without opening each picture.
import { hasPhoto } from "./report-rules.js";
import { photoThumb } from "./proof.js";
import { h, dm, dayName, pill } from "./dom.js";

// rows: classes in the order of the list. onOpen(s) shows the large picture, onInvalid(s) refuses it.
export function photoWall(user, rows, { studentsOf, teacherOf, onOpen, onInvalid }) {
  const shown = rows.filter((s) => s.proof?.key);
  if (!shown.length) return h("p", { class: "note table-empty" }, "No class photos in this list.");
  return h("div", { class: "photo-wall" }, shown.map((s) => h("figure", { "data-wall": s.id },
    photoThumb(user, s, { size: "wall", onClick: () => onOpen(s) }),
    h("figcaption", {}, h("b", { class: "ellipsis" }, studentsOf(s)), h("span", { class: "note ellipsis" }, `${dayName(s.date)} ${dm(s.date)} ${s.time || ""}, ${teacherOf(s)}`),
      hasPhoto(s) ? h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-wall-invalid": s.id, onclick: () => onInvalid(s) }, "Not valid") : pill("Not valid", "rose")))));
}
