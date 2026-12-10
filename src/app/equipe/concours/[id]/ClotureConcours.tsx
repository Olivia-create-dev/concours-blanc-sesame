"use client";

import { Clock } from "lucide-react";
import { useState, useTransition } from "react";
import { cloreConcours, rouvrirConcours } from "@/app/actions/concours";

// Bouton « Clore le concours » ou « Rouvrir le concours », avec une confirmation avant d'agir
export default function ClotureConcours({ concoursId, clos, attente }: {
  concoursId: number;
  clos: boolean;
  attente?: string; // texte affiché à la place du bouton tant qu'une session n'est pas terminée
}) {
  const [aConfirmer, setAConfirmer] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  function valider() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    demarrer(async () => {
      if (clos) await rouvrirConcours(donnees);
      else setErreur((await cloreConcours(donnees)).erreur ?? null);
      setAConfirmer(false);
    });
  }

  const question = clos
    ? "Rouvrir le concours ? Les résultats redeviendront provisoires."
    : "Clore le concours ? Les notes et les rangs deviendront définitifs et le corrigé sera visible par les élèves.";
  const bouton = clos
    ? "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium transition hover:bg-slate-50 active:scale-95"
    : "rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-green-600 active:scale-95";

  if (enCours) return <span className="text-sm">{clos ? "Réouverture…" : "Clôture en cours…"}</span>;
  if (!clos && attente) return <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600"><Clock className="mr-1 inline size-4 align-[-3px]" />{attente}</span>;
  if (erreur) return <span className="text-sm text-red-600">{erreur}</span>;

  return aConfirmer ? (
    <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm">
      {question}
      <button type="button" onClick={valider} className={bouton}>Oui</button>
      <button type="button" onClick={() => setAConfirmer(false)} className="rounded-lg border px-3 py-2">Annuler</button>
    </span>
  ) : (
    <button type="button" onClick={() => setAConfirmer(true)} className={bouton}>
      {clos ? "Rouvrir le concours" : "Clore le concours"}
    </button>
  );
}
