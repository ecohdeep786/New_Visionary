// Curated, scene-specific explanations are also available if the local
// semantic ranker cannot start. A change is a temporary demonstration,
// separate from the step the student is working on.
export function partExplanation(model, name) {
  if (!name) return '';
  if (model === 'plates') {
    if (/positive|red/i.test(name)) return 'The positive plate has lost electrons. It attracts negative charges and repels a positive test charge.';
    if (/negative|blue/i.test(name)) return 'The negative plate has extra electrons. The field points toward it, even though the electrons stay on the conductor.';
    if (/gap|spacing|separation|distance/i.test(name)) return 'This is the gap d, measured straight across from one plate to the other. A smaller gap gives a larger capacitance.';
    if (/field|arrow/i.test(name)) return 'These arrows point in the direction a positive test charge would accelerate. They do not show electrons crossing the gap.';
  }
  if (model === 'trolley') return /force/i.test(name) ? 'The arrow represents the 6 N net force. Its length stays fixed even when the mass changes.' :
    'The trolley and everything it carries accelerate together. Use their combined mass in F = ma.';
  return '';
}

export function sceneExplanation({model, text, setting, content, frames, locale, part, check, tries}) {
  const q = text.toLowerCase();
  const nearby = setting === 0 ? 1 : setting - 1;
  if (locale !== 'en') return [frames[setting+1].text, tries ? content.hint : content.why].join(' ');
  const specific = partExplanation(model, part);
  if (specific && /this|part|that|here|it\b/.test(q)) return specific;
  if (model === 'plates') {
    if (/field|arrows?|direction|positive|negative|electrons?/.test(q)) return 'A tiny positive test charge would be pushed by the positive plate and pulled toward the negative one. That is what the arrows show. Electrons feel the opposite force.';
    if (/voltage|battery|disconnect|isolated|charge/.test(q)) return 'With a battery connected, the voltage stays fixed. At twice the gap the plates hold half the charge, since Q = CV. Disconnect the battery first and the charge stays put instead. The voltage then doubles.';
    if (/dielectric|insulator|material/.test(q)) return 'The insulating layer between the plates is called a dielectric. Its charges shift slightly in the field. A higher permittivity lets the capacitor store more charge at the same voltage.';
    if (/area|size/.test(q)) return 'Imagine placing two identical capacitors side by side and connecting their matching plates. Twice the plate area holds twice the charge at the same voltage. We keep area fixed here to isolate the gap.';
    if (/farad|what (is|does).*capacit|meaning|per volt/.test(q)) return 'Capacitance is the charge stored on one plate per volt across the plates. If 2 volts holds 6 picocoulombs, that is 3 picofarads. A camera flash uses the energy stored in this electric field.';
    if (/closer|farther|further|gap|separat|distance|2d|3d|hal[fv]|inverse|why|understand|confused|explain|simpl|stuck/.test(q)) {
      if (tries > 1) return 'Which part is tricky, the meaning of capacitance or dividing by distance? Start with 12 pF at d. At 2d, divide 12 by 2. At 3d, divide 12 by 3.';
      return 'Think of a pressure sensor. Pressing brings its plates closer, so it can hold more charge per volt. Here we change only the gap. At '+content.settings[setting]+', '+content.results[setting]+'. The gap is in the denominator of C = εA/d.';
    }
  }
  if (model === 'trolley') return 'Compare an empty shopping trolley with a loaded one. With the same push, the heavier one takes longer to gain speed. Here 6 N divided by '+content.settings[setting]+' gives '+content.results[setting].split(' · ')[0]+'. We ignore friction to isolate the effect of mass.';
  if (model === 'current' && /volt|charge|resist|current|why/.test(q)) return 'Think of voltage like water pressure and resistance like a narrow pipe. More pressure drives a greater flow through the same pipe. Charge is already in the circuit, unlike water arriving from a tap. '+frames[setting+1].text;
  if (/another|simpl|confus|don.t|stuck|unsure|understand|help/.test(q)) return tries > 1
    ? 'Is it the meaning of '+content.input.toLowerCase()+' or the change in the result? '+check.hint
    : [frames[setting+1].text,frames[nearby+1]?.text,content.why].filter(Boolean).join(' ');
  return '';
}
