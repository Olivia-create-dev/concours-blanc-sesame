"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { Lock, Plus } from "lucide-react";
import { ajouterMatiere, modifierMatiere, supprimerMatiere } from "@/app/actions/concours";

type Matiere = { epreuveId: number; nom: string; duree: number; nbQuestions: number };
type Ecole = { id: number; nom: string };

const champ = "h-9 rounded-lg border border-slate-300 px-2 hover:border-slate-500";
const bouton = "h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:opacity-50";

// Matières du concours : modifiables et supprimables en brouillon, ajout avec coefficient par école
export default function Matieres({ concoursId, matieres, ecoles, verrouille }: {
  concoursId: number;
  matieres: Matiere[];
  ecoles: Ecole[];
  verrouille: boolean;
}) {
  return (
    <div className="space-y-4">
      {verrouille && (
        <p className="px-4 text-sm text-slate-500"><Lock className="mr-1 inline size-4 align-[-3px]" />Concours publié : les matières ne peuvent plus être modifiées.</p>
      )}
      <table className="w-full table-fixed text-sm">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            <th className="p-3">Libellé</th>
            <th className="w-36 p-3">Durée (min)</th>
            <th className="w-36 p-3">Questions</th>
            <th className="w-64 p-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {matieres.map((m) => <Ligne key={m.epreuveId} concoursId={concoursId} matiere={m} verrouille={verrouille} />)}
        </tbody>
      </table>
      {!verrouille && <Ajout concoursId={concoursId} ecoles={ecoles} />}
    </div>
  );
}

// Une matière : affichage, modification sur place ou suppression avec confirmation
function Ligne({ concoursId, matiere, verrouille }: { concoursId: number; matiere: Matiere; verrouille: boolean }) {
  const [mode, setMode] = useState<"lecture" | "modifier" | "supprimer">("lecture");
  const [etat, action, enCours] = useActionState(modifierMatiere, undefined);
  const [suppression, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const formulaire = `matiere-${matiere.epreuveId}`;

  function supprimer() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    donnees.set("epreuveId", String(matiere.epreuveId));
    demarrer(async () => {
      setErreur((await supprimerMatiere(donnees)).erreur ?? null);
      setMode("lecture");
    });
  }

  if (mode === "modifier") {
    return (
      <tr className="border-t border-slate-100 bg-slate-50 align-top">
        <td className="p-2"><input form={formulaire} name="nom" defaultValue={matiere.nom} className={`${champ} w-full`} /></td>
        <td className="p-2"><input form={formulaire} name="duree" type="number" min={1} max={600} defaultValue={matiere.duree} className={`${champ} w-24`} /></td>
        <td className="p-2"><input form={formulaire} name="nbQuestions" type="number" min={1} max={200} defaultValue={matiere.nbQuestions} className={`${champ} w-24`} /></td>
        <td className="space-y-1 p-2">
          <form id={formulaire} onSubmit={(e) => {
            e.preventDefault();
            const donnees = new FormData(e.currentTarget);
            startTransition(() => action(donnees));
          }} className="grid grid-cols-2 gap-2">
            <input type="hidden" name="concoursId" value={concoursId} />
            <input type="hidden" name="epreuveId" value={matiere.epreuveId} />
            <button type="submit" disabled={enCours} className={bouton}>{enCours ? "…" : "Enregistrer"}</button>
            <button type="button" onClick={() => setMode("lecture")} className={bouton}>Fermer</button>
          </form>
          {etat?.message && <p className={etat.ok ? "text-green-700" : "text-red-600"}>{etat.message}</p>}
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-slate-100 transition-colors hover:bg-slate-50">
      <td className="p-3 font-medium">{matiere.nom}</td>
      <td className="p-3">{matiere.duree}</td>
      <td className="p-3">{matiere.nbQuestions}</td>
      <td className="space-y-1 p-3">
        {verrouille ? (
          <span className="text-slate-400">Verrouillé</span>
        ) : suppression ? (
          <span>Suppression…</span>
        ) : mode === "supprimer" ? (
          <div className="space-y-2 rounded-lg bg-amber-50 p-2">
            <p>Supprimer {matiere.nom} de ce concours, avec son sujet, son corrigé, ses horaires et ses coefficients ?</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={supprimer} className="h-9 rounded-lg bg-red-700 text-sm font-medium text-white hover:bg-red-600">Supprimer</button>
              <button type="button" onClick={() => setMode("lecture")} className={bouton}>Annuler</button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMode("modifier")} className={bouton}>Modifier</button>
            <button type="button" onClick={() => setMode("supprimer")}
              className="h-9 rounded-lg border border-red-300 bg-white px-3 text-sm font-medium text-red-700 hover:bg-red-50">Supprimer</button>
          </div>
        )}
        {erreur && <p role="alert" className="text-red-600">{erreur}</p>}
      </td>
    </tr>
  );
}

// Formulaire d'ajout : libellé, durée, nombre de questions et un coefficient par école
function Ajout({ concoursId, ecoles }: { concoursId: number; ecoles: Ecole[] }) {
  const [etat, action, enCours] = useActionState(ajouterMatiere, undefined);

  return (
    <form
      key={etat?.ok ? etat.message : "ajout"}
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3 border-t border-slate-100 p-4 text-sm"
    >
      <h3 className="font-medium">Ajouter une matière</h3>
      <input type="hidden" name="concoursId" value={concoursId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">Libellé<input name="nom" required className={`${champ} w-64`} /></label>
        <label className="flex flex-col gap-1">Durée (min)<input name="duree" type="number" min={1} max={600} required className={`${champ} w-28`} /></label>
        <label className="flex flex-col gap-1">Questions<input name="nbQuestions" type="number" min={1} max={200} required className={`${champ} w-28`} /></label>
        {ecoles.map((e) => (
          <label key={e.id} className="flex flex-col gap-1">Coef. {e.nom}
            <input name={`coef_${e.id}`} type="number" min={0} max={50} required className={`${champ} w-28`} />
          </label>
        ))}
        <button type="submit" disabled={enCours} className={`${bouton} inline-flex items-center gap-1.5`}>
          <Plus className="size-4" />{enCours ? "Ajout…" : "Ajouter"}
        </button>
      </div>
      {etat?.message && <p role="status" className={etat.ok ? "text-green-700" : "text-red-600"}>{etat.message}</p>}
    </form>
  );
}
