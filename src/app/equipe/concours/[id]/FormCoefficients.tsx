"use client";

import { startTransition, useActionState } from "react";
import { modifierCoefficients } from "@/app/actions/equipe";

type Ecole = { id: number; nom: string; coefs: Record<number, number> };
type Matiere = { id: number; nom: string };

// Tableau des coefficients : une ligne par école, une colonne par matière, tout est modifiable
export default function FormCoefficients({ concoursId, ecoles, matieres, verrouille }: {
  concoursId: number;
  ecoles: Ecole[];
  matieres: Matiere[];
  verrouille: boolean;
}) {
  const [etat, action, enCours] = useActionState(modifierCoefficients, undefined);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
    >
      <input type="hidden" name="concoursId" value={concoursId} />
      <fieldset disabled={verrouille}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">École</th>
              {matieres.map((m) => <th key={m.id} className="p-3 text-center">{m.nom}</th>)}
            </tr>
          </thead>
          <tbody>
            {ecoles.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="p-3 font-medium">{e.nom}</td>
                {matieres.map((m) => (
                  <td key={m.id} className="p-2 text-center">
                    <input type="number" min={0} max={50} name={`c_${e.id}_${m.id}`} defaultValue={e.coefs[m.id] ?? 0}
                      className="w-16 rounded border border-slate-300 px-2 py-1 text-center disabled:bg-slate-50" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </fieldset>
      {!verrouille && (
        <div className="flex items-center gap-3 p-4">
          <button type="submit" disabled={enCours}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 active:scale-95 disabled:opacity-60">
            {enCours ? "Enregistrement…" : "Enregistrer les coefficients"}
          </button>
          {etat?.message && <span className={`text-sm ${etat.ok ? "text-green-700" : "text-red-600"}`}>{etat.message}</span>}
        </div>
      )}
    </form>
  );
}
