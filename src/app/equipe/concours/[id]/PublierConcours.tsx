"use client";

import { useState, useTransition } from "react";
import { publierConcours } from "@/app/actions/concours";

// Bouton « Publier le concours » : confirmation, puis liste de ce qui manque si le concours n'est pas prêt
export default function PublierConcours({ concoursId, pret }: { concoursId: number; pret: boolean }) {
  const [aConfirmer, setAConfirmer] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreurs, setErreurs] = useState<string[]>([]);

  function valider() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    demarrer(async () => {
      setErreurs((await publierConcours(donnees)).erreurs ?? []);
      setAConfirmer(false);
    });
  }

  const bouton = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 active:scale-95";

  if (enCours) return <span className="text-sm">Publication…</span>;

  return (
    <div className="space-y-2">
      {aConfirmer ? (
        <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm">
          Publier le concours ? Les élèves inscrits verront leurs épreuves et leurs horaires.
          <button type="button" onClick={valider} className={bouton}>Oui</button>
          <button type="button" onClick={() => setAConfirmer(false)} className="rounded-lg border px-3 py-2">Annuler</button>
        </span>
      ) : (
        <button type="button" onClick={() => setAConfirmer(true)} disabled={!pret} title={pret ? undefined : "Terminez d'abord les étapes ci-dessous"}
          className={`${bouton} disabled:cursor-not-allowed disabled:opacity-40`}>Publier le concours</button>
      )}
      {erreurs.length > 0 && (
        <ul role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-left text-sm text-red-700">
          <li className="font-semibold">Publication impossible :</li>
          {erreurs.map((e) => <li key={e}>• {e}</li>)}
        </ul>
      )}
    </div>
  );
}
