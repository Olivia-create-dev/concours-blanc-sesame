"use client";

import { useState, useTransition } from "react";
import { supprimerConcours } from "@/app/actions/concours";

// Bouton « Supprimer le concours » (brouillon) : la confirmation liste tout ce qui disparaîtra
export default function SupprimerConcours({ concoursId, aSupprimer }: { concoursId: number; aSupprimer: string[] }) {
  const [aConfirmer, setAConfirmer] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  function valider() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    demarrer(async () => setErreur((await supprimerConcours(donnees)).erreur ?? null));
  }

  if (enCours) return <span className="text-sm">Suppression…</span>;

  return aConfirmer ? (
    <div className="max-w-md space-y-2 rounded-lg border border-red-300 bg-red-50 p-3 text-left text-sm">
      <p className="font-semibold text-red-700">Supprimer définitivement ce concours ? Disparaîtront avec lui :</p>
      <ul className="list-inside list-disc">{aSupprimer.map((d) => <li key={d}>{d}</li>)}</ul>
      <p>Les comptes des élèves sont conservés. Cette action est irréversible.</p>
      <div className="flex gap-2">
        <button type="button" onClick={valider} className="rounded-lg bg-red-700 px-3 py-1.5 text-white hover:bg-red-600">Supprimer</button>
        <button type="button" onClick={() => setAConfirmer(false)} className="rounded-lg border bg-white px-3 py-1.5">Annuler</button>
      </div>
      {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    </div>
  ) : (
    <button type="button" onClick={() => setAConfirmer(true)}
      className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm text-red-700 transition hover:bg-red-50 active:scale-95">
      Supprimer le concours
    </button>
  );
}
