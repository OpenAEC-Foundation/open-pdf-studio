// Miniaturen één voor één tekenen (#1500). Wat het laatst in beeld kwam, gaat
// voor: bij snel scrollen wacht de gebruiker niet op pagina's die al voorbij
// zijn. Een pagina die uit beeld gaat voordat ze aan de beurt was, vervalt.

export function maakMiniatuurRij(teken) {
  let wachtend = []; // { pagina, doel, klaar }
  let bezig = null;
  let gestopt = false;

  async function werk() {
    if (bezig || gestopt) return;
    const taak = wachtend.pop();
    if (!taak) return;
    bezig = taak;
    let beeld = null;
    try {
      beeld = await teken(taak.pagina, taak.doel);
    } catch (e) {
      console.warn('[miniatuur] pagina', taak.pagina, e);
    }
    bezig = null;
    taak.klaar(taak.vervallen || gestopt ? null : beeld);
    werk();
  }

  return {
    vraag(pagina, doel) {
      return new Promise((klaar) => {
        wachtend.push({ pagina, doel, klaar });
        werk();
      });
    },
    laatVallen(pagina) {
      if (bezig?.pagina === pagina) bezig.vervallen = true;
      const weg = wachtend.filter((w) => w.pagina === pagina);
      wachtend = wachtend.filter((w) => w.pagina !== pagina);
      for (const w of weg) w.klaar(null);
    },
    stop() {
      gestopt = true;
      for (const w of wachtend) w.klaar(null);
      wachtend = [];
    },
  };
}
