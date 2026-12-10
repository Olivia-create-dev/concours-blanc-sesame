"use server";

import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { demanderJson, extraireTextePdf } from "@/lib/ia";
import { questionsEnEcart } from "@/lib/ecarts";
import { epreuveVerrouillee } from "@/lib/verrou";
import { controlerSujet, INSTRUCTIONS_SUJET, SCHEMA_SUJET, type SujetExtrait } from "@/lib/import-sujet";
import {
  controlerCorrige,
  INSTRUCTIONS_CORRIGE,
  INSTRUCTIONS_VERIFICATION,
  SCHEMA_CORRIGE,
  SCHEMA_VERIFICATION,
  type AnomaliesCorrige,
  type CorrigeExtrait,
  type Lettre,
  type VerificationIA,
} from "@/lib/import-corrige";
import {
  controlerExplications,
  INSTRUCTIONS_EXPLICATIONS,
  SCHEMA_EXPLICATIONS,
  type ExplicationsRedigees,
} from "@/lib/import-explications";

export type EtatImport = { erreur?: string } | undefined;

// Vérifie que l'utilisateur est bien de l'équipe
async function sessionEquipe() {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  return session;
}

// Lit un sujet PDF avec l'IA, contrôle le résultat et le met en attente de validation
export async function importerSujet(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  await sessionEquipe();
  const epreuveId = Number(formData.get("epreuveId"));
  const fichier = formData.get("fichier");
  if (!(fichier instanceof File) || fichier.type !== "application/pdf") return { erreur: "Choisissez un fichier PDF." };

  const epreuve = (await pool.query("SELECT concours_id, nb_questions FROM epreuves WHERE id = $1", [epreuveId])).rows[0];
  if (!epreuve) return { erreur: "Épreuve introuvable." };
  if (await epreuveVerrouillee(epreuveId)) return { erreur: "Concours clos : plus aucune modification possible." };

  let importId: number;
  try {
    const texte = await extraireTextePdf(fichier);
    const sujet = await demanderJson<SujetExtrait>({
      nom: "sujet_qcm",
      instructions: INSTRUCTIONS_SUJET,
      texte,
      schema: SCHEMA_SUJET,
    });
    sujet.questions.sort((a, b) => a.numero - b.numero);
    const anomalies = controlerSujet(sujet, epreuve.nb_questions);

    const res = await pool.query(
      `INSERT INTO imports_ia (epreuve_id, type, fichier_nom, json_extrait, anomalies)
       VALUES ($1, 'sujet', $2, $3, $4) RETURNING id`,
      [epreuveId, fichier.name, JSON.stringify(sujet), JSON.stringify(anomalies)]
    );
    importId = res.rows[0].id;
  } catch (err) {
    console.error(err);
    return { erreur: "La lecture par l'IA a échoué. Réessayez dans un instant." };
  }
  redirect(`/equipe/concours/${epreuve.concours_id}/import/${importId}`);
}

// Valide le sujet relu (et éventuellement corrigé) par l'équipe : les questions entrent dans l'épreuve
export async function validerSujet(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  const session = await sessionEquipe();
  const importId = Number(formData.get("importId"));

  const imp = (await pool.query(
    `SELECT i.id, i.epreuve_id, i.json_extrait, i.statut, i.fichier_nom, e.concours_id, e.nb_questions, m.nom AS matiere
     FROM imports_ia i JOIN epreuves e ON e.id = i.epreuve_id JOIN matieres m ON m.id = e.matiere_id
     WHERE i.id = $1 AND i.type = 'sujet'`,
    [importId]
  )).rows[0];
  if (!imp || imp.statut !== "a_valider") return { erreur: "Cet import n'est plus en attente de validation." };
  if (await epreuveVerrouillee(imp.epreuve_id)) return { erreur: "Concours clos : plus aucune modification possible." };

  // Le sujet tel que relu par l'équipe (champs du formulaire)
  const sujet = imp.json_extrait as SujetExtrait;
  for (const q of sujet.questions) {
    for (const champ of ["enonce", "choix_a", "choix_b", "choix_c", "choix_d"] as const) {
      q[champ] = String(formData.get(`q${q.numero}_${champ}`) ?? q[champ]).trim();
    }
  }
  const anomalies = controlerSujet(sujet, imp.nb_questions);
  if (anomalies.bloquantes.length) return { erreur: `Validation impossible : ${anomalies.bloquantes.join(" ")}` };

  const copies = await pool.query("SELECT COUNT(*) AS n FROM copies WHERE epreuve_id = $1", [imp.epreuve_id]);
  if (Number(copies.rows[0].n) > 0) return { erreur: "Des élèves ont déjà composé : le sujet ne peut plus être remplacé." };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Remplace les questions et textes partagés éventuels de l'épreuve
    await client.query("DELETE FROM questions WHERE epreuve_id = $1", [imp.epreuve_id]);
    await client.query("DELETE FROM contextes WHERE epreuve_id = $1", [imp.epreuve_id]);

    const idsContextes = new Map<string, number>();
    for (const c of sujet.contextes) {
      const res = await client.query(
        "INSERT INTO contextes (epreuve_id, titre, contenu) VALUES ($1, $2, $3) RETURNING id",
        [imp.epreuve_id, c.titre, c.contenu]
      );
      idsContextes.set(c.ref, res.rows[0].id);
    }
    for (const q of sujet.questions) {
      await client.query(
        `INSERT INTO questions (epreuve_id, numero, contexte_id, enonce, choix_a, choix_b, choix_c, choix_d)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [imp.epreuve_id, q.numero, q.contexte_ref ? idsContextes.get(q.contexte_ref) : null,
          q.enonce, q.choix_a, q.choix_b, q.choix_c, q.choix_d]
      );
    }

    // Les autres imports de sujet en attente pour cette épreuve deviennent caducs
    await client.query(
      "UPDATE imports_ia SET statut = 'rejete' WHERE epreuve_id = $1 AND type = 'sujet' AND statut = 'a_valider' AND id <> $2",
      [imp.epreuve_id, importId]
    );
    await client.query(
      "UPDATE imports_ia SET statut = 'valide', json_extrait = $2, valide_par = $3, valide_le = now() WHERE id = $1",
      [importId, JSON.stringify(sujet), session.userId]
    );
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'validation_sujet', $3, $4)",
      [session.userId, imp.concours_id, imp.matiere, `${sujet.questions.length} questions (${imp.fichier_nom})`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { erreur: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  redirect(`/equipe/concours/${imp.concours_id}`);
}

// Rejette un import : rien n'entre dans le concours
export async function rejeterImport(formData: FormData) {
  const session = await sessionEquipe();
  const importId = Number(formData.get("importId"));
  const res = await pool.query(
    `UPDATE imports_ia i SET statut = 'rejete', valide_par = $2, valide_le = now()
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     WHERE e.id = i.epreuve_id AND i.id = $1 AND i.statut = 'a_valider'
     RETURNING e.concours_id, m.nom AS matiere, i.fichier_nom`,
    [importId, session.userId]
  );
  if (res.rows[0]) {
    const r = res.rows[0];
    await pool.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant) VALUES ($1, $2, 'rejet_import', $3, $4)",
      [session.userId, r.concours_id, r.matiere, r.fichier_nom]
    );
  }
  redirect(res.rows[0] ? `/equipe/concours/${res.rows[0].concours_id}` : "/equipe");
}

export type EtatEdition = { ok?: boolean; message?: string } | undefined;

// Enregistre les corrections faites à la main sur les questions d'un sujet déjà validé
export async function enregistrerQuestions(_etat: EtatEdition, formData: FormData): Promise<EtatEdition> {
  const session = await sessionEquipe();
  const epreuveId = Number(formData.get("epreuveId"));

  const copies = await pool.query("SELECT COUNT(*) AS n FROM copies WHERE epreuve_id = $1", [epreuveId]);
  if (Number(copies.rows[0].n) > 0) return { ok: false, message: "Des élèves ont déjà composé : les questions sont verrouillées." };

  const epreuve = (await pool.query(
    "SELECT e.concours_id, m.nom AS matiere FROM epreuves e JOIN matieres m ON m.id = e.matiere_id WHERE e.id = $1",
    [epreuveId]
  )).rows[0];
  if (!epreuve) return { ok: false, message: "Épreuve introuvable." };
  if (await epreuveVerrouillee(epreuveId)) return { ok: false, message: "Concours clos : plus aucune modification possible." };

  const questions = (await pool.query(
    "SELECT id, numero, enonce, choix_a, choix_b, choix_c, choix_d, bonne_reponse FROM questions WHERE epreuve_id = $1 ORDER BY numero",
    [epreuveId]
  )).rows;
  const ecarts = await questionsEnEcart(epreuveId);

  // Bonne réponse : modifiable uniquement sur les questions en écart
  const reponsesModifiees: { id: number; numero: number; avant: string; apres: string }[] = [];
  for (const q of questions.filter((x) => ecarts.includes(x.numero) && x.bonne_reponse)) {
    const apres = String(formData.get(`q${q.numero}_bonne_reponse`) ?? q.bonne_reponse);
    if (!["A", "B", "C", "D"].includes(apres)) return { ok: false, message: `Question ${q.numero} : réponse invalide.` };
    if (apres !== q.bonne_reponse) reponsesModifiees.push({ id: q.id, numero: q.numero, avant: q.bonne_reponse, apres });
  }

  const champs = ["enonce", "choix_a", "choix_b", "choix_c", "choix_d"] as const;
  const modifiees: { id: number; numero: number; avant: Record<string, string>; apres: Record<string, string> }[] = [];

  for (const q of questions) {
    const apres: Record<string, string> = {};
    for (const champ of champs) apres[champ] = String(formData.get(`q${q.numero}_${champ}`) ?? q[champ]).trim();

    // Aucun champ ne peut rester vide
    if (champs.some((champ) => !apres[champ])) {
      return { ok: false, message: `Question ${q.numero} : un champ est vide, rien n'a été enregistré.` };
    }
    if (champs.some((champ) => apres[champ] !== q[champ])) {
      const avant = Object.fromEntries(champs.filter((c) => apres[c] !== q[c]).map((c) => [c, q[c]]));
      modifiees.push({ id: q.id, numero: q.numero, avant, apres: Object.fromEntries(Object.keys(avant).map((c) => [c, apres[c]])) });
      Object.assign(q, apres);
    }
  }

  const total = modifiees.length + reponsesModifiees.length;
  if (total === 0) return { ok: true, message: "Aucune modification." };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const m of modifiees) {
      const q = questions.find((x) => x.id === m.id);
      await client.query(
        "UPDATE questions SET enonce = $2, choix_a = $3, choix_b = $4, choix_c = $5, choix_d = $6 WHERE id = $1",
        [m.id, q.enonce, q.choix_a, q.choix_b, q.choix_c, q.choix_d]
      );
      await client.query(
        "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_question', $3, $4, $5)",
        [session.userId, epreuve.concours_id, `${epreuve.matiere}, question ${m.numero}`, JSON.stringify(m.avant), JSON.stringify(m.apres)]
      );
    }
    for (const r of reponsesModifiees) {
      await client.query("UPDATE questions SET bonne_reponse = $2 WHERE id = $1", [r.id, r.apres]);
      await client.query(
        "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_reponse', $3, $4, $5)",
        [session.userId, epreuve.concours_id, `${epreuve.matiere}, question ${r.numero}`, r.avant, r.apres]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { ok: false, message: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  return { ok: true, message: `${total} modification${total > 1 ? "s" : ""} enregistrée${total > 1 ? "s" : ""} (inscrite${total > 1 ? "s" : ""} au journal du concours).` };
}

// Lit un corrigé PDF avec l'IA, fait répondre l'IA seule aux questions, puis compare les deux
export async function importerCorrige(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  await sessionEquipe();
  const epreuveId = Number(formData.get("epreuveId"));
  const fichier = formData.get("fichier");
  if (!(fichier instanceof File) || fichier.type !== "application/pdf") return { erreur: "Choisissez un fichier PDF." };

  const epreuve = (await pool.query("SELECT concours_id, nb_questions FROM epreuves WHERE id = $1", [epreuveId])).rows[0];
  if (!epreuve) return { erreur: "Épreuve introuvable." };
  if (await epreuveVerrouillee(epreuveId)) return { erreur: "Concours clos : plus aucune modification possible." };

  // Le corrigé s'appuie sur les questions déjà validées
  const questions = (await pool.query(
    `SELECT q.numero, q.enonce, q.choix_a, q.choix_b, q.choix_c, q.choix_d, c.contenu AS contexte
     FROM questions q LEFT JOIN contextes c ON c.id = q.contexte_id
     WHERE q.epreuve_id = $1 ORDER BY q.numero`,
    [epreuveId]
  )).rows;
  if (questions.length !== epreuve.nb_questions) return { erreur: "Validez d'abord le sujet complet de cette épreuve." };

  // Texte des questions donné à l'IA pour la double vérification (sans aucune réponse)
  const contextesVus = new Set<string>();
  const texteQuestions = questions.map((q) => {
    let bloc = "";
    if (q.contexte && !contextesVus.has(q.contexte)) {
      contextesVus.add(q.contexte);
      bloc += `Texte ou documents :\n${q.contexte}\n\n`;
    }
    return `${bloc}Question ${q.numero}. ${q.enonce}\nA) ${q.choix_a}\nB) ${q.choix_b}\nC) ${q.choix_c}\nD) ${q.choix_d}`;
  }).join("\n\n");

  let importId: number;
  try {
    const texteCorrige = await extraireTextePdf(fichier);
    // Les deux lectures sont lancées en même temps et restent indépendantes
    const [corrige, verification] = await Promise.all([
      demanderJson<CorrigeExtrait>({ nom: "corrige_qcm", instructions: INSTRUCTIONS_CORRIGE, texte: texteCorrige, schema: SCHEMA_CORRIGE }),
      demanderJson<VerificationIA>({
        nom: "verification_qcm", instructions: INSTRUCTIONS_VERIFICATION, texte: texteQuestions,
        schema: SCHEMA_VERIFICATION, effort: "medium",
      }),
    ]);
    corrige.reponses.sort((a, b) => a.numero - b.numero);
    const anomalies = controlerCorrige(corrige, epreuve.nb_questions, verification);

    const res = await pool.query(
      `INSERT INTO imports_ia (epreuve_id, type, fichier_nom, json_extrait, anomalies)
       VALUES ($1, 'corrige', $2, $3, $4) RETURNING id`,
      [epreuveId, fichier.name, JSON.stringify(corrige), JSON.stringify(anomalies)]
    );
    importId = res.rows[0].id;
  } catch (err) {
    console.error(err);
    return { erreur: "La lecture par l'IA a échoué. Réessayez dans un instant." };
  }
  redirect(`/equipe/concours/${epreuve.concours_id}/import/${importId}`);
}

// Valide le corrigé : seules les questions en écart peuvent recevoir une autre réponse que celle du professeur
export async function validerCorrige(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  const session = await sessionEquipe();
  const importId = Number(formData.get("importId"));

  const imp = (await pool.query(
    `SELECT i.id, i.epreuve_id, i.json_extrait, i.anomalies, i.statut, i.fichier_nom, e.concours_id, m.nom AS matiere
     FROM imports_ia i JOIN epreuves e ON e.id = i.epreuve_id JOIN matieres m ON m.id = e.matiere_id
     WHERE i.id = $1 AND i.type = 'corrige'`,
    [importId]
  )).rows[0];
  if (!imp || imp.statut !== "a_valider") return { erreur: "Cet import n'est plus en attente de validation." };
  if (await epreuveVerrouillee(imp.epreuve_id)) return { erreur: "Concours clos : plus aucune modification possible." };

  const corrige = imp.json_extrait as CorrigeExtrait;
  const anomalies = imp.anomalies as AnomaliesCorrige;
  if (anomalies.bloquantes.length) return { erreur: `Validation impossible : ${anomalies.bloquantes.join(" ")}` };

  const copies = await pool.query("SELECT COUNT(*) AS n FROM copies WHERE epreuve_id = $1", [imp.epreuve_id]);
  if (Number(copies.rows[0].n) > 0) return { erreur: "Des élèves ont déjà composé : le corrigé ne peut plus être remplacé." };

  // Décision de l'équipe pour chaque écart
  const tranches: { numero: number; corrige: Lettre; retenue: Lettre }[] = [];
  for (const e of anomalies.ecarts) {
    const retenue = String(formData.get(`q${e.numero}_reponse`) ?? e.corrige) as Lettre;
    if (!["A", "B", "C", "D"].includes(retenue)) return { erreur: `Question ${e.numero} : réponse invalide.` };
    tranches.push({ numero: e.numero, corrige: e.corrige, retenue });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const r of corrige.reponses) {
      const retenue = tranches.find((t) => t.numero === r.numero)?.retenue ?? r.reponse;
      await client.query(
        "UPDATE questions SET bonne_reponse = $3, explication = $4 WHERE epreuve_id = $1 AND numero = $2",
        [imp.epreuve_id, r.numero, retenue, r.explication]
      );
    }
    await client.query(
      "UPDATE imports_ia SET statut = 'rejete' WHERE epreuve_id = $1 AND type = 'corrige' AND statut = 'a_valider' AND id <> $2",
      [imp.epreuve_id, importId]
    );
    await client.query(
      "UPDATE imports_ia SET statut = 'valide', valide_par = $2, valide_le = now() WHERE id = $1",
      [importId, session.userId]
    );
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'validation_corrige', $3, $4)",
      [session.userId, imp.concours_id, imp.matiere,
        `${corrige.reponses.length} réponses, ${corrige.errata.length} erratum(s), ${anomalies.ecarts.length} écart(s) tranché(s) (${imp.fichier_nom})`]
    );
    // Chaque réponse changée par l'équipe est tracée à part
    for (const t of tranches.filter((t) => t.retenue !== t.corrige)) {
      await client.query(
        "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'reponse_tranchee', $3, $4, $5)",
        [session.userId, imp.concours_id, `${imp.matiere}, question ${t.numero}`, t.corrige, t.retenue]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { erreur: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  redirect(`/equipe/concours/${imp.concours_id}`);
}

// Fait rédiger par l'IA les explications manquantes d'un corrigé déjà validé, puis les met en attente de relecture
export async function redigerExplications(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  await sessionEquipe();
  const epreuveId = Number(formData.get("epreuveId"));

  const epreuve = (await pool.query("SELECT concours_id FROM epreuves WHERE id = $1", [epreuveId])).rows[0];
  if (!epreuve) return { erreur: "Épreuve introuvable." };
  if (await epreuveVerrouillee(epreuveId)) return { erreur: "Concours clos : plus aucune modification possible." };

  // Un import déjà en attente pour cette épreuve : on l'ouvre au lieu d'en relancer un
  const attente = (await pool.query(
    "SELECT id FROM imports_ia WHERE epreuve_id = $1 AND statut = 'a_valider' ORDER BY id DESC LIMIT 1",
    [epreuveId]
  )).rows[0];
  if (attente) redirect(`/equipe/concours/${epreuve.concours_id}/import/${attente.id}`);

  const questions = (await pool.query(
    `SELECT q.numero, q.enonce, q.choix_a, q.choix_b, q.choix_c, q.choix_d, q.bonne_reponse, c.contenu AS contexte
     FROM questions q LEFT JOIN contextes c ON c.id = q.contexte_id
     WHERE q.epreuve_id = $1 AND q.bonne_reponse IS NOT NULL AND (q.explication IS NULL OR q.explication = '')
     ORDER BY q.numero`,
    [epreuveId]
  )).rows;
  if (questions.length === 0) return { erreur: "Toutes les questions ont déjà une explication." };

  // Texte envoyé à l'IA : chaque question avec sa bonne réponse validée
  const contextesVus = new Set<string>();
  const texte = questions.map((q) => {
    let bloc = "";
    if (q.contexte && !contextesVus.has(q.contexte)) {
      contextesVus.add(q.contexte);
      bloc += `Texte ou documents :\n${q.contexte}\n\n`;
    }
    return `${bloc}Question ${q.numero}. ${q.enonce}\nA) ${q.choix_a}\nB) ${q.choix_b}\nC) ${q.choix_c}\nD) ${q.choix_d}\nBonne réponse : ${q.bonne_reponse}`;
  }).join("\n\n");

  let importId: number;
  try {
    const redigees = await demanderJson<ExplicationsRedigees>({
      nom: "explications_qcm", instructions: INSTRUCTIONS_EXPLICATIONS, texte, schema: SCHEMA_EXPLICATIONS,
    });
    redigees.explications.sort((a, b) => a.numero - b.numero);
    const anomalies = controlerExplications(redigees, questions);

    const res = await pool.query(
      `INSERT INTO imports_ia (epreuve_id, type, fichier_nom, json_extrait, anomalies)
       VALUES ($1, 'explications', NULL, $2, $3) RETURNING id`,
      [epreuveId, JSON.stringify(redigees), JSON.stringify(anomalies)]
    );
    importId = res.rows[0].id;
  } catch (err) {
    console.error(err);
    return { erreur: "La rédaction par l'IA a échoué. Réessayez dans un instant." };
  }
  redirect(`/equipe/concours/${epreuve.concours_id}/import/${importId}`);
}

// Valide les explications relues : un texte effacé laisse la question sans explication
export async function validerExplications(_etat: EtatImport, formData: FormData): Promise<EtatImport> {
  const session = await sessionEquipe();
  const importId = Number(formData.get("importId"));

  const imp = (await pool.query(
    `SELECT i.id, i.epreuve_id, i.json_extrait, i.statut, e.concours_id, m.nom AS matiere
     FROM imports_ia i JOIN epreuves e ON e.id = i.epreuve_id JOIN matieres m ON m.id = e.matiere_id
     WHERE i.id = $1 AND i.type = 'explications'`,
    [importId]
  )).rows[0];
  if (!imp || imp.statut !== "a_valider") return { erreur: "Cet import n'est plus en attente de validation." };
  if (await epreuveVerrouillee(imp.epreuve_id)) return { erreur: "Concours clos : plus aucune modification possible." };

  const bonnes = new Map((await pool.query(
    "SELECT numero, bonne_reponse FROM questions WHERE epreuve_id = $1", [imp.epreuve_id]
  )).rows.map((q) => [q.numero as number, q.bonne_reponse as string]));

  // Texte retenu pour chaque question, tel que relu par l'équipe
  const retenues: { numero: number; texte: string }[] = [];
  for (const e of (imp.json_extrait as ExplicationsRedigees).explications) {
    const texte = String(formData.get(`q${e.numero}_explication`) ?? "").trim();
    if (!texte) continue;
    // Une explication de la mauvaise lettre ne passe que si l'équipe l'a réécrite
    if (e.reponse !== bonnes.get(e.numero) && texte === e.explication.trim()) {
      return { erreur: `Question ${e.numero} : l'IA explique une autre réponse que la bonne. Réécrivez ou effacez ce texte.` };
    }
    retenues.push({ numero: e.numero, texte });
  }
  if (retenues.length === 0) return { erreur: "Aucune explication à enregistrer." };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let n = 0;
    for (const r of retenues) {
      // Seules les questions encore sans explication sont remplies
      const res = await client.query(
        "UPDATE questions SET explication = $3 WHERE epreuve_id = $1 AND numero = $2 AND (explication IS NULL OR explication = '')",
        [imp.epreuve_id, r.numero, r.texte]
      );
      n += res.rowCount ?? 0;
    }
    await client.query(
      "UPDATE imports_ia SET statut = 'valide', valide_par = $2, valide_le = now() WHERE id = $1",
      [importId, session.userId]
    );
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'validation_explications', $3, $4)",
      [session.userId, imp.concours_id, imp.matiere, `${n} explication${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""}`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { erreur: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  redirect(`/equipe/concours/${imp.concours_id}`);
}
