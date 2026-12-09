"use client";

import { startTransition, useActionState } from "react";
import { validerSujet } from "@/app/actions/import";

type Question = {
  numero: number;
  contexte_ref: string | null;
  enonce: string;
  choix_a: string;
  choix_b: string;
  choix_c: string;
  choix_d: string;
};

const CHAMPS = [
  ["choix_a", "A"],
  ["choix_b", "B"],
  ["choix_c", "C"],
  ["choix_d", "D"],
] as const;

// Relecture des questions extraites : chaque champ reste modifiable avant validation
export default function ValidationSujet({ importId, questions }: { importId: number; questions: Question[] }) {
  const [etat, action, enCours] = useActionState(validerSujet, undefined);

  return (
    // Envoi manuel : le formulaire garde ce qui a été saisi si la validation est refusée
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="importId" value={importId} />
      {questions.map((q) => (
        <fieldset key={q.numero} className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
          <legend className="text-sm font-semibold">
            Question {q.numero}
            {q.contexte_ref && <span className="ml-2 text-xs text-slate-500">(texte partagé {q.contexte_ref})</span>}
          </legend>
          <textarea name={`q${q.numero}_enonce`} defaultValue={q.enonce} rows={2}
            className="w-full rounded border border-slate-300 p-2 text-sm" />
          {CHAMPS.map(([champ, lettre]) => (
            <label key={champ} className="flex items-center gap-2 text-sm">
              <span className="w-5 font-semibold">{lettre})</span>
              <input name={`q${q.numero}_${champ}`} defaultValue={q[champ]}
                className="flex-1 rounded border border-slate-300 px-2 py-1" />
            </label>
          ))}
        </fieldset>
      ))}

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-200 bg-slate-100 py-3">
        <button type="submit" disabled={enCours} className="rounded-lg bg-green-700 px-5 py-2 font-medium text-white disabled:opacity-50">
          {enCours ? "Enregistrement…" : "Valider le sujet"}
        </button>
        {etat?.erreur && <span role="alert" className="text-sm text-red-600">{etat.erreur}</span>}
      </div>
    </form>
  );
}
