"use client";

import { TriangleAlert } from "lucide-react";
import { startTransition, useActionState } from "react";
import { redigerExplications, validerExplications } from "@/app/actions/import";

type Ligne = { numero: number; enonce: string; bonneReponse: string; texteBonneReponse: string; explication: string; autreLettre: string | null };

// Relecture des explications rédigées par l'IA : chaque texte reste modifiable, un texte effacé n'est pas enregistré
export default function ValidationExplications({ importId, lignes }: { importId: number; lignes: Ligne[] }) {
  const [etat, action, enCours] = useActionState(validerExplications, undefined);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="importId" value={importId} />
      <div className="space-y-3">
        {lignes.map((l) => (
          <div key={l.numero} className={`rounded-xl p-4 shadow-sm ${l.autreLettre ? "border border-red-300 bg-red-50" : "bg-white"}`}>
            <p className="font-medium">{l.numero}. {l.enonce}</p>
            <p className="mt-1 text-sm text-green-700">Bonne réponse : {l.bonneReponse}) {l.texteBonneReponse}</p>
            {l.autreLettre && (
              <p className="mt-1 text-sm font-semibold text-red-700">
                <TriangleAlert className="mr-1 inline size-4 align-[-3px]" />L&apos;IA explique la réponse {l.autreLettre} : réécrivez ou effacez ce texte.
              </p>
            )}
            <textarea name={`q${l.numero}_explication`} defaultValue={l.explication} rows={2}
              className="mt-2 w-full rounded border border-slate-300 p-2 text-sm" />
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-200 bg-slate-100 py-3">
        <button type="submit" disabled={enCours}
          className="rounded-lg bg-green-700 px-5 py-2 font-medium text-white transition hover:bg-green-600 active:scale-95 disabled:opacity-60">
          {enCours ? "Enregistrement…" : "Valider les explications"}
        </button>
        {etat?.erreur && <span role="alert" className="text-sm text-red-600">{etat.erreur}</span>}
      </div>
    </form>
  );
}

// Bouton du tableau de bord : désactivé pendant la rédaction, pour éviter de lancer l'IA deux fois
export function BoutonExplications({ epreuveId, nbManquantes }: { epreuveId: number; nbManquantes: number }) {
  const [etat, action, enCours] = useActionState(redigerExplications, undefined);

  return (
    <form action={action} className="flex w-full flex-col gap-2">
      <input type="hidden" name="epreuveId" value={epreuveId} />
      <button type="submit" disabled={enCours}
        className="flex h-9 w-full items-center justify-center rounded-lg bg-jaune px-3 text-sm font-medium text-slate-900 hover:bg-jaune-fonce disabled:cursor-wait disabled:opacity-60">
        {enCours ? "Rédaction par l'IA…" : `Rédiger ${nbManquantes} explication${nbManquantes > 1 ? "s" : ""}`}
      </button>
      {etat?.erreur && <p className="text-red-600">{etat.erreur}</p>}
    </form>
  );
}
