import Link from "next/link";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { seDeconnecter } from "@/app/actions/auth";
import { epreuvesDeLEleve, formatHeure, formatJour, heureServeur, type EtatEpreuve } from "@/lib/epreuves";
import { resultatsDefinitifs, resultatsDeLEleve } from "@/lib/resultats";
import CompteARebours from "./CompteARebours";

const LIBELLES: Record<EtatEpreuve, string> = {
  a_venir: "À venir",
  en_cours: "En cours",
  rendue: "Rendue",
  non_passee: "Non passée",
};

// Accueil élève : prochaine épreuve, liste des épreuves, résultats provisoires ou définitifs (concours clos)
export default async function AccueilEleve() {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const res = await pool.query("SELECT prenom FROM users WHERE id = $1", [session.userId]);
  const epreuves = await epreuvesDeLEleve(session.userId);
  const prochaine = epreuves.find((e) => e.etat === "en_cours" || e.etat === "a_venir");
  const clos = epreuves[0]?.concoursClos ?? false;
  const resultats = !epreuves[0]
    ? null
    : clos
      ? await resultatsDefinitifs(epreuves[0].concoursId, session.userId)
      : await resultatsDeLEleve(epreuves[0].concoursId, session.userId);
  const maintenant = heureServeur();

  return (
    <main className="min-h-screen bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Bonjour {res.rows[0]?.prenom}</h1>
            <p className="text-sm text-slate-500">
              {epreuves[0]?.concours ?? "Aucun concours en cours"}
              {epreuves[0]?.session === "rattrapage" && (
                <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Session de rattrapage</span>
              )}
            </p>
          </div>
          <form action={seDeconnecter}>
            <button type="submit" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">Se déconnecter</button>
          </form>
        </header>

        {prochaine && (
          <section className="rounded-xl bg-white p-6 shadow">
            <p className="text-sm text-slate-500">Prochaine épreuve</p>
            <h2 className="text-xl font-semibold">{prochaine.matiere}</h2>
            <p className="text-sm">
              {formatJour(prochaine.debut)}, de {formatHeure(prochaine.debut)} à {formatHeure(prochaine.fin)}
              {" "}({prochaine.dureeMin} min, {prochaine.nbQuestions} questions)
            </p>
            {prochaine.etat === "a_venir" ? (
              <p className="mt-4">
                Début dans <CompteARebours cible={prochaine.debut.toISOString()} serveurMaintenant={maintenant} />
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                <p>
                  L&apos;épreuve est ouverte. Fin dans{" "}
                  <CompteARebours cible={prochaine.fin.toISOString()} serveurMaintenant={maintenant} />
                </p>
                <Link href={`/eleve/epreuve/${prochaine.epreuveId}`}
                  className="inline-block rounded-lg bg-slate-900 px-5 py-2 font-medium text-white">
                  {prochaine.copieId ? "Reprendre l'épreuve" : "Commencer l'épreuve"}
                </Link>
              </div>
            )}
          </section>
        )}

        <section className="overflow-hidden rounded-xl bg-white shadow">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Épreuve</th>
                <th className="p-3">Horaire</th>
                <th className="p-3">État</th>
                <th className="p-3 text-right">Note</th>
              </tr>
            </thead>
            <tbody>
              {epreuves.map((e, i) => {
                const note = resultats?.notes[i]?.note;
                return (
                  <tr key={e.epreuveId} className="border-t border-slate-100">
                    <td className="p-3 font-medium">{e.matiere}</td>
                    <td className="p-3">{formatJour(e.debut)}, {formatHeure(e.debut)} à {formatHeure(e.fin)}</td>
                    <td className="p-3">
                      {LIBELLES[e.etat]}
                      {clos && e.etat === "rendue" && (
                        <Link href={`/eleve/corrige/${e.epreuveId}`} className="ml-2 text-xs font-medium underline">Voir le corrigé</Link>
                      )}
                    </td>
                    <td className="p-3 text-right font-mono">{note != null ? `${note.toFixed(2)} / 20` : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* Moyenne et rang provisoires pour chaque école */}
        {resultats && (
          <section className="rounded-xl bg-white p-6 shadow">
            <h2 className="mb-1 text-lg font-semibold">Mon classement {clos ? "définitif" : "provisoire"} par école</h2>
            {resultats.epreuvesRestantes > 0 ? (
              <p className="text-sm text-slate-600">
                {clos
                  ? `Non classé : ${resultats.epreuvesRestantes} épreuve${resultats.epreuvesRestantes > 1 ? "s" : ""} non passée${resultats.epreuvesRestantes > 1 ? "s" : ""}.`
                  : `Non classé : il reste ${resultats.epreuvesRestantes} épreuve${resultats.epreuvesRestantes > 1 ? "s" : ""} à passer. Le classement s'affiche quand toutes les épreuves sont rendues.`}
              </p>
            ) : (
              <table className="mt-3 w-full text-sm">
                <thead className="text-left text-slate-500">
                  <tr>
                    <th className="py-2">École</th>
                    <th className="py-2 text-right">Moyenne</th>
                    <th className="py-2 text-right">Rang</th>
                  </tr>
                </thead>
                <tbody>
                  {resultats.ecoles.map((e) => (
                    <tr key={e.ecole} className="border-t border-slate-100">
                      <td className="py-2 font-medium">{e.ecole}</td>
                      <td className="py-2 text-right font-mono">{e.moyenne?.toFixed(2)} / 20</td>
                      <td className="py-2 text-right">{e.rang === 1 ? "1er" : `${e.rang}e`} sur {e.nbClasses}{clos ? "" : " à ce jour"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        <p className="text-xs text-slate-400">
          {clos ? "Concours clos : résultats définitifs." : "Résultats provisoires tant que le concours n'est pas clos."} Heure de Paris, actualisé à {formatHeure(new Date(maintenant))}.
        </p>
      </div>
    </main>
  );
}
