"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inscrireRattrapage } from "@/app/actions/equipe";

// Bouton groupé « Inscrire tous les absents au rattrapage », avec une confirmation avant d'agir
export default function RattrapageGroupe({ concoursId, eleveIds }: { concoursId: number; eleveIds: number[] }) {
  const router = useRouter();
  const [aConfirmer, setAConfirmer] = useState(false);
  const [enCours, demarrer] = useTransition();
  const nb = eleveIds.length;

  function inscrireTous() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    eleveIds.forEach((id) => donnees.append("eleveId", String(id)));
    demarrer(async () => {
      await inscrireRattrapage(donnees);
      setAConfirmer(false);
      router.refresh();
    });
  }

  const bouton = "rounded border border-amber-400 bg-white px-3 py-1 text-sm font-medium transition hover:bg-amber-100 active:scale-95 disabled:opacity-60";

  if (enCours) return <span className="text-sm">Inscription de {nb} élève{nb > 1 ? "s" : ""}…</span>;

  return aConfirmer ? (
    <span className="inline-flex items-center gap-2 text-sm">
      Inscrire {nb} élève{nb > 1 ? "s" : ""} au rattrapage ?
      <button type="button" onClick={inscrireTous} className={bouton}>Oui</button>
      <button type="button" onClick={() => setAConfirmer(false)} className="rounded border px-3 py-1">Annuler</button>
    </span>
  ) : (
    <button type="button" onClick={() => setAConfirmer(true)} className={bouton}>
      Inscrire {nb > 1 ? `les ${nb} absents` : "l'absent"} au rattrapage
    </button>
  );
}
