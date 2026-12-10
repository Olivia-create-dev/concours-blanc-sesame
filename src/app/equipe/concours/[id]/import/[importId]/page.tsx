import { CircleCheck } from "lucide-react";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { rejeterImport } from "@/app/actions/import";
import type { Anomalies, SujetExtrait } from "@/lib/import-sujet";
import type { AnomaliesCorrige, CorrigeExtrait } from "@/lib/import-corrige";
import ValidationSujet from "./ValidationSujet";
import ValidationCorrige from "./ValidationCorrige";
import ValidationExplications from "./ValidationExplications";
import type { ExplicationsRedigees } from "@/lib/import-explications";
import FilAriane from "../../../../FilAriane";

// Écran de validation d'un sujet ou d'un corrigé lu par l'IA, ou des explications rédigées par l'IA
export default async function PageImport({ params }: { params: Promise<{ id: string; importId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const { id, importId } = await params;
  const imp = (await pool.query(
    `SELECT i.id, i.type, i.epreuve_id, i.fichier_nom, i.json_extrait, i.anomalies, i.statut, m.nom AS matiere, e.nb_questions, c.nom AS concours
     FROM imports_ia i JOIN epreuves e ON e.id = i.epreuve_id JOIN matieres m ON m.id = e.matiere_id JOIN concours c ON c.id = e.concours_id
     WHERE i.id = $1 AND e.concours_id = $2`,
    [Number(importId), Number(id)]
  )).rows[0];
  if (!imp) redirect(`/equipe/concours/${id}`);

  const estCorrige = imp.type === "corrige";
  const estExplications = imp.type === "explications";
  const anomalies = imp.anomalies as Anomalies | AnomaliesCorrige;
  const ecarts = estCorrige ? (anomalies as AnomaliesCorrige).ecarts : [];
  const sujet = estCorrige || estExplications ? null : (imp.json_extrait as SujetExtrait);
  const redigees = estExplications ? (imp.json_extrait as ExplicationsRedigees) : null;
  const titre = estExplications ? "Explications" : estCorrige ? "Corrigé" : "Sujet";
  const corrige = estCorrige ? (imp.json_extrait as CorrigeExtrait) : null;

  // Pour un corrigé ou des explications : énoncés et choix des questions validées
  const questionsValidees = estCorrige || estExplications
    ? new Map((await pool.query(
      "SELECT numero, enonce, choix_a, choix_b, choix_c, choix_d, bonne_reponse FROM questions WHERE epreuve_id = $1",
      [imp.epreuve_id]
    )).rows.map((q) => [q.numero as number, q]))
    : new Map();

  return (
    <main className="flex-1 bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-4">
        <FilAriane etapes={[
          { libelle: "Concours", href: "/equipe" },
          { libelle: imp.concours, href: `/equipe/concours/${id}` },
          { libelle: estExplications ? `Explications de ${imp.matiere}` : `Import du ${estCorrige ? "corrigé" : "sujet"} de ${imp.matiere}` },
        ]} />
        <h1 className="text-3xl font-extrabold tracking-tight">{titre} de {imp.matiere} {estExplications ? "rédigées" : "lu"} par l&apos;IA</h1>
        <p className="text-sm text-slate-500">
          {estExplications ? "" : `Fichier : ${imp.fichier_nom}. `}
          {estExplications
            ? `${redigees!.explications.length} explications rédigées pour les questions qui n'en avaient pas. Relisez-les : vous pouvez modifier ou effacer chaque texte.`
            : estCorrige
            ? `${corrige!.reponses.length} réponses trouvées pour ${imp.nb_questions} questions.`
            : `${sujet!.questions.length} questions trouvées sur ${imp.nb_questions} attendues.`}
          {" "}Rien n&apos;entre dans le concours avant votre validation.
        </p>

        {/* Résultat des contrôles automatiques */}
        {anomalies.bloquantes.length > 0 && (
          <section className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm">
            <h2 className="font-semibold text-red-700">À corriger avant validation</h2>
            <ul className="list-inside list-disc">{anomalies.bloquantes.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}
        {anomalies.avertissements.length > 0 && (
          <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
            <h2 className="font-semibold">À vérifier</h2>
            <ul className="list-inside list-disc">{anomalies.avertissements.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}
        {estCorrige && (
          <section className={`rounded-xl border p-4 text-sm ${ecarts.length ? "border-red-300 bg-red-50" : "border-green-300 bg-green-50"}`}>
            <h2 className="font-semibold">Double vérification</h2>
            <p>
              L&apos;IA a répondu seule aux questions, sans voir le corrigé.{" "}
              {ecarts.length
                ? `${ecarts.length} désaccord${ecarts.length > 1 ? "s" : ""} avec le corrigé du professeur (en rouge) : choisissez la réponse retenue.`
                : <><CircleCheck className="mr-1 inline size-4 align-[-3px] text-green-700" />Elle est d&apos;accord avec le corrigé du professeur sur toutes les questions.</>}
            </p>
          </section>
        )}
        {sujet && anomalies.bloquantes.length === 0 && anomalies.avertissements.length === 0 && (
          <p className="rounded-xl border border-green-300 bg-green-50 p-3 text-sm"><CircleCheck className="mr-1 inline size-4 align-[-3px] text-green-700" />Contrôles automatiques réussis.</p>
        )}

        {/* Textes partagés repérés par l'IA (sujet) */}
        {sujet?.contextes.map((c) => (
          <section key={c.ref} className="rounded-xl border border-slate-300 bg-amber-50 p-4">
            <h2 className="font-semibold">Texte partagé {c.ref}{c.titre ? ` : ${c.titre}` : ""}</h2>
            <p className="whitespace-pre-line text-sm">{c.contenu}</p>
          </section>
        ))}

        {imp.statut === "a_valider" ? (
          <>
            <form action={rejeterImport}>
              <input type="hidden" name="importId" value={imp.id} />
              <button type="submit" className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm text-red-700 transition hover:bg-red-50 active:scale-95">
                Rejeter cet import
              </button>
            </form>
            {estExplications ? (
              <ValidationExplications
                importId={imp.id}
                lignes={redigees!.explications.map((e) => {
                  const q = questionsValidees.get(e.numero);
                  const bonne = q?.bonne_reponse ?? "";
                  return {
                    numero: e.numero,
                    enonce: q?.enonce ?? "",
                    bonneReponse: bonne,
                    texteBonneReponse: q?.[`choix_${bonne.toLowerCase()}`] ?? "",
                    explication: e.explication,
                    autreLettre: e.reponse !== bonne ? e.reponse : null,
                  };
                })}
              />
            ) : estCorrige ? (
              <ValidationCorrige
                importId={imp.id}
                ecarts={ecarts}
                lignes={corrige!.reponses.map((r) => ({
                  numero: r.numero,
                  enonce: questionsValidees.get(r.numero)?.enonce ?? "",
                  choix: ["a", "b", "c", "d"].map((x) => questionsValidees.get(r.numero)?.[`choix_${x}`] ?? ""),
                  reponse: r.reponse,
                  explication: r.explication,
                }))}
              />
            ) : (
              <ValidationSujet importId={imp.id} questions={sujet!.questions} />
            )}
          </>
        ) : (
          <p className="text-sm">Cet import est déjà {imp.statut === "valide" ? "validé" : "rejeté"}.</p>
        )}
      </div>
    </main>
  );
}
