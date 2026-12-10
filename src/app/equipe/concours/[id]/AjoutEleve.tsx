"use client";

import { Check, Copy } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { ajouterEleve } from "@/app/actions/equipe";

// Formulaire d'ajout d'un élève : le code d'accès créé s'affiche une seule fois, à transmettre à l'élève
export default function AjoutEleve({ concoursId }: { concoursId: number }) {
  const [etat, action, enCours] = useActionState(ajouterEleve, undefined);
  const champ = "rounded border border-slate-300 px-2 py-1";
  const [copie, setCopie] = useState<string | null>(null); // code déjà copié

  return (
    <div className="space-y-3">
      {/* Le formulaire se vide après chaque ajout réussi (nouveau code = nouvelle clé) */}
      <form
        key={etat?.code ?? "vide"}
        onSubmit={(e) => {
          e.preventDefault();
          const donnees = new FormData(e.currentTarget);
          startTransition(() => action(donnees));
        }}
        className="flex flex-wrap items-end gap-2 text-sm"
      >
        <input type="hidden" name="concoursId" value={concoursId} />
        <label className="flex flex-col">Prénom<input name="prenom" required className={champ} /></label>
        <label className="flex flex-col">Nom<input name="nom" required className={champ} /></label>
        <label className="flex flex-col">Email<input name="email" type="email" required className={champ} /></label>
        <button type="submit" disabled={enCours}
          className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white transition hover:bg-slate-700 active:scale-95 disabled:cursor-wait disabled:opacity-60">
          {enCours ? "Ajout…" : "Ajouter l'élève"}
        </button>
      </form>
      <p className="text-xs text-slate-500">
        Un élève déjà connu (même email) n&apos;est pas recréé : il est inscrit à ce concours et reçoit un nouveau code, utile s&apos;il a perdu le sien.
      </p>

      {etat?.message && (
        <div role="status" className={`rounded-lg border p-3 text-sm ${etat.ok ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50 text-red-700"}`}>
          <p>{etat.message}</p>
          {etat.code && (
            <p className="mt-1">
              Code d&apos;accès : <span className="font-mono font-semibold">{etat.code}</span>
              <button type="button" onClick={async () => { await navigator.clipboard.writeText(etat.code!); setCopie(etat.code!); }}
                className="ml-2 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs hover:bg-slate-50">
                {copie === etat.code ? <><Check className="inline size-3.5" /> Copié</> : <><Copy className="inline size-3.5" /> Copier</>}
              </button>
              {" "}(à transmettre à l&apos;élève : il ne sera plus affiché après avoir quitté la page).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
