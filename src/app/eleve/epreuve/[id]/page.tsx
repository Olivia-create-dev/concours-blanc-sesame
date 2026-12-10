import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { epreuvesDeLEleve, heureServeur } from "@/lib/epreuves";
import Copie from "./Copie";

// Page d'épreuve : accessible seulement pendant le créneau de l'élève
export default async function PageEpreuve({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const { id } = await params;
  const epreuves = await epreuvesDeLEleve(session.userId);
  const epreuve = epreuves.find((e) => e.epreuveId === Number(id));
  if (!epreuve || epreuve.concoursClos || epreuve.etat !== "en_cours") redirect("/eleve");

  // Crée la copie au premier accès (une seule copie par élève et par épreuve)
  let copieId = epreuve.copieId;
  if (!copieId) {
    const res = await pool.query(
      `INSERT INTO copies (eleve_id, epreuve_id, creneau_id) VALUES ($1, $2, $3)
       ON CONFLICT (eleve_id, epreuve_id) DO UPDATE SET eleve_id = EXCLUDED.eleve_id
       RETURNING id`,
      [session.userId, epreuve.epreuveId, epreuve.creneauId]
    );
    copieId = res.rows[0].id as number;
  }

  // Les questions, sans les bonnes réponses
  const questions = await pool.query(
    `SELECT id, numero, contexte_id, enonce, choix_a, choix_b, choix_c, choix_d
     FROM questions WHERE epreuve_id = $1 ORDER BY numero`,
    [epreuve.epreuveId]
  );
  const contextes = await pool.query("SELECT id, titre, contenu FROM contextes WHERE epreuve_id = $1", [epreuve.epreuveId]);
  const reponses = await pool.query("SELECT question_id, choix FROM reponses WHERE copie_id = $1", [copieId]);

  return (
    <Copie
      copieId={copieId}
      matiere={epreuve.matiere}
      fin={epreuve.fin.toISOString()}
      serveurMaintenant={heureServeur()}
      questions={questions.rows}
      contextes={contextes.rows}
      reponsesInitiales={Object.fromEntries(reponses.rows.map((r) => [r.question_id, r.choix]))}
    />
  );
}
