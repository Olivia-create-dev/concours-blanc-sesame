"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inscrireRattrapage } from "@/app/actions/equipe";

// Bouton « Inscrire au rattrapage » d'un élève : affiche « Inscrit » quelques secondes avant de rafraîchir la page,
// pour que les autres boutons ne se décalent pas sous le curseur
export default function BoutonRattrapage({ concoursId, eleveId }: { concoursId: number; eleveId: number }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [inscrit, setInscrit] = useState(false);

  function inscrire() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    donnees.set("eleveId", String(eleveId));
    donnees.set("differer", "1");
    demarrer(async () => {
      await inscrireRattrapage(donnees);
      setInscrit(true);
      setTimeout(() => router.refresh(), 2500);
    });
  }

  if (inscrit) return <span className="ml-2 text-xs font-medium text-green-700"><Check className="inline size-3.5" /> Inscrit au rattrapage</span>;

  return (
    <button type="button" onClick={inscrire} disabled={enCours}
      className="ml-2 rounded border border-amber-400 bg-white px-2 py-0.5 text-xs font-medium transition hover:bg-amber-100 active:scale-95 disabled:opacity-60">
      {enCours ? "Inscription…" : "Inscrire au rattrapage"}
    </button>
  );
}
