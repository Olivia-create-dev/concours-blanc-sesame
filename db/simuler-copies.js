// Crée des copies de démo pour les élèves qui n'ont pas encore composé une épreuve terminée
// Lancement : node --env-file=.env.local db/simuler-copies.js "Compétences digitales" [rattrapage]
const { Pool } = require("pg");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const matiere = process.argv[2] || "Compétences digitales";
const session = process.argv[3] === "rattrapage" ? "rattrapage" : "principale"; // session principale par défaut
const LETTRES = ["A", "B", "C", "D"];

async function simuler() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Le créneau de l'épreuve choisie, dans la session demandée
    const epreuve = await client.query(
      `SELECT e.id, e.concours_id, e.duree_min, cr.id AS creneau_id, cr.debut,
              cr.debut + e.duree_min * interval '1 minute' AS fin, now() AS maintenant
       FROM epreuves e
       JOIN matieres m ON m.id = e.matiere_id
       JOIN creneaux cr ON cr.epreuve_id = e.id AND cr.session = $2
       WHERE m.nom = $1
       ORDER BY e.concours_id LIMIT 1`,
      [matiere, session]
    );
    const ep = epreuve.rows[0];
    if (!ep) throw new Error(`Épreuve introuvable : ${matiere}`);
    if (ep.maintenant < ep.fin) throw new Error(`L'épreuve « ${matiere} » n'est pas encore terminée.`);

    // Élèves de la session demandée qui n'ont pas de copie pour cette épreuve
    const eleves = await client.query(
      `SELECT i.eleve_id FROM inscriptions i
       WHERE i.concours_id = $1 AND i.session = $3
         AND NOT EXISTS (SELECT 1 FROM copies cp WHERE cp.eleve_id = i.eleve_id AND cp.epreuve_id = $2)`,
      [ep.concours_id, ep.id, session]
    );
    const questions = await client.query("SELECT id, bonne_reponse FROM questions WHERE epreuve_id = $1", [ep.id]);

    for (const { eleve_id } of eleves.rows) {
      // Chaque élève a son niveau : entre 40 % et 95 % de bonnes réponses, et quelques questions laissées vides
      const niveau = 0.4 + Math.random() * 0.55;
      const tauxReponse = 0.8 + Math.random() * 0.2;
      const minutesUtilisees = Math.round(ep.duree_min * (0.6 + Math.random() * 0.4));

      const copie = await client.query(
        `INSERT INTO copies (eleve_id, epreuve_id, creneau_id, commencee_le, rendue_le, mode_rendu)
         VALUES ($1, $2, $3, $4, $4::timestamptz + $5 * interval '1 minute', 'manuel') RETURNING id`,
        [eleve_id, ep.id, ep.creneau_id, ep.debut, minutesUtilisees]
      );

      for (const q of questions.rows) {
        if (Math.random() > tauxReponse) continue; // sans réponse
        const fausses = LETTRES.filter((l) => l !== q.bonne_reponse);
        const choix = Math.random() < niveau ? q.bonne_reponse : fausses[Math.floor(Math.random() * 3)];
        await client.query("INSERT INTO reponses (copie_id, question_id, choix) VALUES ($1, $2, $3)", [
          copie.rows[0].id, q.id, choix,
        ]);
      }
    }

    await client.query("COMMIT");
    console.log(`${eleves.rows.length} copies simulées pour « ${matiere} » (session ${session}).`);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Erreur, rien n'a été enregistré :", err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

simuler();
