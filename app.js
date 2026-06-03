/* ═══════════════════════════════════════════════════════
   Devis CECB — Application Logic
   Swisstopo autocomplete · RegBL · Pricing · Bexio API
   ═══════════════════════════════════════════════════════ */

// ==========================================
// CONFIGURATION & TARIFS
// ==========================================
const TARIFS = {
    base_price: 500,
    km_factor_proche: 0.9,
    km_factor_loin: 0.7,
    km_seuil: 25,
    surface_factor_petit: 0.7,
    surface_factor_grand: 0.6,
    surface_seuil: 750,
    plus_factor_petit: 3.69,
    plus_factor_moyen: 2.29,
    plus_factor_grand: 1.79,
    plus_seuil_petit: 160,
    plus_seuil_grand: 750,
    plus_price_max: 1989,
    frais_emission_cecb: 80,
    frais_emission_cecb_plus: 110,
    frais_maj_transfert_cecb: 90,
    frais_maj_cecb: 30,
    demande_subvention_cecb_plus: 155,
    conseil_restitution_cecb_plus: 155,
    prix_conseil_incitatif: 0,
    forfait_normal: 0,
    forfait_express: 155,
    forfait_urgent: 310,
    pct_acompte: 30,
    // AMO Énergie
    taux_amo_pct: 7,
    taux_horaire_depassement_amo: 155,
    subv_pb_m13: 490,
    subv_pb_pac: 290,
    subv_pb_bois: 290,
    subv_pb_solaire_therm: 290,
    subv_pb_reseau_cad: 290,
    maj_cecb_post_travaux: 135,
    maj_cecb_post_travaux_rabais_pct: 100,
    // Mise à l'enquête (phase 33) — méthode forfait : prix = base + coef × SRE × complexité
    dossier_diren_base: 1200,         dossier_diren_coef: 0.90,
    dossier_complexite_simple: 0.90,
    dossier_complexite_moyen: 1.00,
    dossier_complexite_complexe: 1.20,
    // Mandat physique du bâtiment (Arphybat, phases SIA) : prix = heures × taux horaire
    taux_horaire_physbat: 135,
    // Forfait de montage du dossier de subvention, par mesure Programme Bâtiment
    pb_dossier_m01: 250,  pb_dossier_ip14: 120, pb_dossier_m15: 120,
    pb_dossier_m02: 150,  pb_dossier_m03: 180,  pb_dossier_m05: 180,
    pb_dossier_m06: 200,  pb_dossier_m07: 180,  pb_dossier_m08: 150,
    pb_dossier_m09: 150,  pb_dossier_m13: 350,  pb_dossier_im07: 155,
    // AMO — pondération phases (5,6,8,9,10 = 100%, autres = extras additifs)
    amo_poids_phase_1: 8,   // Définition objectifs
    amo_poids_phase_2: 15,  // Études préliminaires
    amo_poids_phase_3: 15,  // Avant-projet
    amo_poids_phase_4: 8,   // Projet de l'ouvrage
    amo_poids_phase_5: 12,  // Demande autorisation
    amo_poids_phase_6: 23,  // Appel d'offres
    amo_poids_phase_7: 8,   // Demande subvention
    amo_poids_phase_8: 11,  // Projet exécution
    amo_poids_phase_9: 38,  // Exécution de l'ouvrage
    amo_poids_phase_10: 16, // Mise en service
    // AMO — régression linéaire continue sur Montant B
    amo_reg_seuil_bas: 100000,
    amo_reg_seuil_haut: 1000000,
    amo_reg_coef_max: 1.00,
    amo_reg_coef_min: 0.65
};

const BEXIO_IDS = {
    user_id: 1,
    mwst_type: 0,
    currency_id: 1,
    language_id: 2,  // 1=DE, 2=FR, 3=IT, 4=EN
    article_cecb: 1,            // Etablissement d'un certificat CECB
    article_cecb_plus: 3,       // Etablissement d'un certificat CECB Plus, en sus
    article_frais_emission: 10, // Frais d'emission du rapport CECB
    article_forfait_execution: 12, // Prise de mesure (pas de plans)
    tax_id: 28,                 // TVA 8.1%
    unit_id: 3,                  // 3 = forfait (ensemble / "ens")
    unit_id_heures: 2            // 2 = heures ("h")  [1 = "Stk"/pièce, 4 = "%ETP"]
};

const ETA_CONSULT_COORDS = { lat: 46.4571, lon: 6.3375 };

// Toutes les requetes Bexio passent par le proxy local (server.py)
function getBexioUrl(endpoint) {
    return '/api/bexio' + endpoint;
}

// State
let buildingData = null;
let searchTimeout = null;
let currentView = 'form';
let tempTarifs = null; // Tarifs temporaires (one-shot, en memoire uniquement)
let cachedDistanceKm = 0; // Distance calculee via Google Maps
const TARIF_HISTORY_KEY = 'devis_tarifs_history';

// ==========================================
// DRAFTS (BROUILLONS)
// ==========================================
const DRAFTS_KEY = 'devis-drafts';

function getDrafts() {
    try { return JSON.parse(localStorage.getItem(DRAFTS_KEY)) || []; }
    catch (e) { return []; }
}

function saveDraft() {
    const form = document.getElementById('devisForm');
    const fd = new FormData(form);
    const data = {};
    fd.forEach((v, k) => { data[k] = v; });

    // Generer un label lisible
    const client = data.type_contact === 'Societe'
        ? (data.nom_entreprise || 'Societe')
        : ((data.prenom || '') + ' ' + (data.nom_famille || '')).trim() || 'Sans nom';
    const adresse = data.rue_facturation || data.rue_batiment || '';

    const drafts = getDrafts();
    const draft = {
        id: Date.now(),
        date: new Date().toISOString(),
        label: client + (adresse ? ' — ' + adresse : ''),
        data
    };

    drafts.unshift(draft);
    if (drafts.length > 20) drafts.pop();
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    renderDraftsList();
    addLog('Brouillon sauvegarde: ' + draft.label, 'success');
}

function loadDraft(id) {
    const drafts = getDrafts();
    const draft = drafts.find(d => d.id === id);
    if (!draft || !draft.data) return;

    const fd = draft.data;
    Object.keys(fd).forEach(key => {
        const el = document.getElementById(key);
        if (el) {
            el.value = fd[key];
            if (el.tagName === 'SELECT') el.dispatchEvent(new Event('change'));
        }
    });

    // Re-check adresse identique
    if (fd.adresse_identique === 'on') {
        document.getElementById('adresse_identique').checked = true;
        document.getElementById('adresse_identique').dispatchEvent(new Event('change'));
    }

    addLog('Brouillon charge: ' + draft.label, 'success');
    updatePricePreview();
}

function deleteDraft(id) {
    let drafts = getDrafts();
    drafts = drafts.filter(d => d.id !== id);
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    renderDraftsList();
    addLog('Brouillon supprime', 'info');
}

function renderDraftsList() {
    const el = document.getElementById('draftsList');
    if (!el) return;

    const drafts = getDrafts();
    if (drafts.length === 0) {
        el.innerHTML = '<div style="color:#708090;font-size:13px">Aucun brouillon</div>';
        return;
    }

    let html = '';
    drafts.forEach(d => {
        const date = new Date(d.date).toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        html += `<div class="draft-item">`;
        html += `<div class="draft-info" onclick="loadDraft(${d.id})" style="cursor:pointer;flex:1">`;
        html += `<span class="draft-label">${escapeHtml(d.label)}</span>`;
        html += `<span class="draft-date">${date}</span>`;
        html += `</div>`;
        html += `<button class="btn-del" onclick="deleteDraft(${d.id})" title="Supprimer">✕</button>`;
        html += `</div>`;
    });
    el.innerHTML = html;
}

// ==========================================
// VIEW NAVIGATION
// ==========================================
function switchView(viewName) {
    currentView = viewName;
    document.querySelectorAll('.container').forEach(el => el.style.display = 'none');
    const target = document.getElementById('view-' + viewName);
    if (target) target.style.display = '';

    document.querySelectorAll('.main-nav a').forEach(a => {
        a.classList.toggle('active', a.dataset.view === viewName);
    });

    if (viewName === 'history') renderHistory();
    if (viewName === 'texts') renderTextsEditor();
}

// ==========================================
// SUBMISSION HISTORY
// ==========================================
const HISTORY_KEY = 'devis-submissions';

function getSubmissions() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; }
    catch (e) { return []; }
}

function saveSubmission(submission) {
    const subs = getSubmissions();
    subs.unshift(submission);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(subs));
}

function renderHistory() {
    const el = document.getElementById('historyTable');
    const subs = getSubmissions();
    const countEl = document.getElementById('historyCount');
    countEl.textContent = subs.length + ' soumission(s)';

    if (subs.length === 0) {
        el.innerHTML = '<div class="price-placeholder" style="padding:40px 0">Aucune soumission enregistree</div>';
        return;
    }

    let html = '<table class="history-table"><thead><tr>';
    html += '<th>Date</th><th>Type</th><th>Client</th><th>Adresse</th><th>Total HT</th><th>Bexio</th><th>Utilisateur</th><th></th>';
    html += '</tr></thead><tbody>';

    subs.forEach((s, i) => {
        const date = new Date(s.date).toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const badgeClass = s.type === 'CECB Plus' ? 'badge-plus' : s.type === 'Conseil Incitatif' ? 'badge-conseil' : 'badge-cecb';
        html += '<tr>';
        html += '<td>' + date + '</td>';
        html += '<td><span class="badge-sm ' + badgeClass + '">' + (s.type || '') + '</span></td>';
        html += '<td>' + escapeHtml(s.client || '') + '</td>';
        html += '<td>' + escapeHtml(s.address || '') + '</td>';
        html += '<td style="font-weight:600">' + (s.total || 0) + ' CHF</td>';
        html += '<td>' + (s.quoteNr ? '#' + s.quoteNr : '<em style="color:#708090">—</em>') + '</td>';
        html += '<td style="font-size:12px;color:#708090">' + escapeHtml(s.user || '') + '</td>';
        html += '<td><button class="btn-reload" onclick="reloadSubmission(' + i + ')">Recharger</button></td>';
        html += '</tr>';
    });

    html += '</tbody></table>';
    el.innerHTML = html;
}

function reloadSubmission(index) {
    const subs = getSubmissions();
    const s = subs[index];
    if (!s || !s.formData) return;

    switchView('form');
    const fd = s.formData;
    Object.keys(fd).forEach(key => {
        const el = document.getElementById(key);
        if (el) {
            el.value = fd[key];
            if (el.tagName === 'SELECT') el.dispatchEvent(new Event('change'));
        }
    });
    addLog('Soumission rechargee: ' + (s.client || ''), 'success');
    updatePricePreview();
}

function exportHistoryCSV() {
    const subs = getSubmissions();
    if (subs.length === 0) return;

    const headers = ['Date', 'Type', 'Client', 'Adresse', 'Total HT', 'Bexio Nr', 'Utilisateur', 'Message'];
    const rows = subs.map(s => [
        new Date(s.date).toLocaleDateString('fr-CH'),
        s.type || '',
        s.client || '',
        s.address || '',
        s.total || 0,
        s.quoteNr || '',
        s.user || '',
        (s.formData && s.formData.message) || ''
    ]);

    let csv = headers.join(';') + '\n';
    rows.forEach(r => {
        csv += r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';') + '\n';
    });

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'devis-historique-' + new Date().toISOString().split('T')[0] + '.csv';
    a.click();
    URL.revokeObjectURL(url);
}

function clearHistory() {
    if (!confirm('Supprimer tout l\'historique des soumissions ?')) return;
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
}

// ==========================================
// TEXT ADMINISTRATION
// ==========================================
const TEXTS_KEY = 'devis-texts';

const DEFAULT_TEXTS = {
    prestations_incluses_cecb: {
        label: 'Prestations incluses — CECB',
        value: 'Notre offre de services prévoit les prestations suivantes :<br><br>Etablissement d\'un CECB®<br>- Déplacement et visite du bâtiment pour relevés des indications nécessaires<br>- Analyse et compilation des documents reçus (factures, relevés de consommations, plans, …)<br>- Calcul et saisie de la SRE (selon affectations)<br>- Calcul, saisie et description des surfaces des éléments de l\'enveloppe (façades, vitrages, …)<br>- Estimation et saisie des coefficients de transmission thermique (valeurs U) des éléments de l\'enveloppe thermique de l\'état initial<br>- Identification et saisie des ponts thermiques de l\'état initial<br>- Estimation des surfaces de l\'enveloppe et de la surface de référence énergétique<br>- Plausibilité : Comparaison et affinage du calcul par rapport aux consommations réelles<br>- Etablissement du Certificat énergétique cantonal du bâtiment (CECB) pour l\'état actuel (pour une seule émission)<br><br>Données à fournir par le client<br>- Accès aux bâtiments (locaux communs et au moins un appartement)<br>- Plans du bâtiment en format PDF (vues en plan, coupes et élévations)<br>- Données de consommation du bâtiment sur les trois dernières années (chauffage et électricité)<br><br>La rémunération comprend tous les services fournis par Êta Consult Sàrl (y compris les dépenses et les frais de déplacement)<br><br>Si des services supplémentaires sont demandés au-delà de cette portée, les honoraires de Êta Consult Sàrl seront basés sur les taux horaires suivants :<br>- Chef de projet : 155 CHF HT (Catégorie C)<br><br>Les accès aux bâtiments sont à garantir en coordination avec nos disponibilités.'
    },
    prestations_non_incluses_cecb: {
        label: 'Prestations non-incluses — CECB',
        value: 'Prestations non-incluses :<br>- Rapport CECB® Plus<br>- Conseil Incitatif Chauffez Renouvelable®'
    },
    prestations_incluses_cecb_plus: {
        label: 'Prestations incluses — CECB Plus',
        value: 'Notre offre de services prévoit les prestations suivantes :<br><br>Etablissement d\'un CECB®<br>- Déplacement et visite du bâtiment pour relevés des indications nécessaires<br>- Analyse et compilation des documents reçus (factures, relevés de consommations, plans, …)<br>- Calcul et saisie de la SRE (selon affectations)<br>- Calcul, saisie et description des surfaces des éléments de l\'enveloppe (façades, vitrages, …)<br>- Estimation et saisie des coefficients de transmission thermique (valeurs U) des éléments de l\'enveloppe thermique de l\'état initial<br>- Identification et saisie des ponts thermiques de l\'état initial<br>- Estimation des surfaces de l\'enveloppe et de la surface de référence énergétique<br>- Plausibilité : comparaison et affinage du calcul par rapport aux consommations réelles<br>- Etablissement du CECB® pour l\'état actuel (pour une seule émission)<br><br>Etablissement d\'un certificat CECB® Plus<br>- Prise de photos supplémentaires pour le rapport de conseil<br>- Établissement de 3 variantes d\'assainissement selon discussion avec le mandant<br>- Estimation des coefficients de transmission thermique (valeurs U) des éléments de l\'enveloppe thermique rénovée<br>- Estimation des subventions pour chaque variante de rénovation proposée<br><br>Données à fournir par le client<br>- Accès aux bâtiments (locaux communs et au moins un appartement)<br>- Plans du bâtiment en format PDF (vues en plan, coupes et élévations)<br>- Données de consommation du bâtiment sur les trois dernières années (chauffage et électricité)<br>La rémunération comprend tous les services fournis par Êta Consult Sàrl (y compris les dépenses et les frais de déplacement)<br><br>Si des services supplémentaires sont demandés au-delà de cette portée, les honoraires de Êta Consult Sàrl seront basés sur les taux horaires suivants :<br>- Chef de projet : 155 CHF HT (Catégorie C)<br>Les accès aux bâtiments sont à garantir en coordination avec nos disponibilités.'
    },
    prestations_non_incluses_cecb_plus: {
        label: 'Prestations non-incluses — CECB Plus',
        value: 'Prestations non-incluses :<br>- Conseil Incitatif Chauffez Renouvelable®'
    },
    prestations_incluses_transfert: {
        label: 'Prestations incluses — Transfert CECB',
        value: 'Notre offre de services prévoit les prestations suivantes :<br><br>Mise à jour d\'un CECB®<br>- Déplacement et visite du bâtiment pour relevés des indications nécessaires<br>- Estimation et saisie des coefficients de transmission thermique (valeurs U) des éléments de l\'enveloppe thermique de l\'état rénové<br>- Etablissement du Certificat énergétique cantonal du bâtiment (CECB) pour l\'état actuel (pour une seule émission)<br><br>Données à fournir par le client<br>- Accès aux bâtiments (locaux communs et au moins un appartement)<br>- Plans du bâtiment en format PDF (vues en plan, coupes et élévations)<br><br>La rémunération comprend tous les services fournis par Êta Consult Sàrl (y compris les dépenses et les frais de déplacement)<br><br>Si des services supplémentaires sont demandés au-delà de cette portée, les honoraires de Êta Consult Sàrl seront basés sur les taux horaires suivants :<br>- Chef de projet : 155 CHF HT (Catégorie C)<br><br>Les accès aux bâtiments sont à garantir en coordination avec nos disponibilités.'
    },
    prestations_non_incluses_transfert: {
        label: 'Prestations non-incluses — Transfert CECB',
        value: 'Prestations non-incluses :<br>- Rapport CECB® Plus<br>- Conseil Incitatif Chauffez Renouvelable®'
    },
    prestations_incluses_conseil: {
        label: 'Prestations incluses — Conseil Incitatif',
        value: 'Prestations incluses :<br>- Conseil personnalisé sur les solutions de chauffage renouvelable<br>- Visite sur site<br>- Etablissement de la checklist Chauffez Renouvelable®<br>- Recommandations adaptées à votre bâtiment'
    },
    responsabilite_cecb: {
        label: 'Clause de responsabilité CECB',
        value: '<strong>Informations importantes et clause de non-responsabilité :</strong><br><br>Les classes CECB sont basées sur une méthode standardisée et simplifiée d\'estimation des besoins énergétiques des bâtiments, appuyés sur des calculs types. La valeur déterminée ne doit pas être entendue comme une valeur absolue et sert uniquement d\'indication à des fins de comparaison avec d\'autres bâtiments.<br><br>Toute responsabilité découlant des déclarations du CECB est exclue. (chapitre 11.1 du règlement d\'utilisation).'
    },
    footer_conditions: {
        label: 'Footer — Conditions de paiement (CECB)',
        value: 'Conditions de paiement : paiement à 20 jours après réception du rapport.'
    },
    footer_conditions_cecb_plus: {
        label: 'Footer — Conditions de paiement (CECB Plus)',
        value: 'Conditions de paiement : Acompte de {pct_acompte}% à la commande, solde à 30 jours après réception du rapport.'
    },
    subventions_cecb_plus: {
        label: 'Subventions — CECB Plus',
        value: '<strong>Subventions cantonales (Canton de Vaud)</strong><br><br>Le Canton de Vaud propose une subvention aux propriétaires de bâtiments construits avant 2000 pour l\'établissement d\'un Certificat énergétique cantonal des bâtiments Plus (CECB Plus). Cette dernière n\'est pas intégrée à la présente offre d\'honoraires.<br><br>L\'aide financière est fixée selon les principes suivants :<br>- Habitat individuel: 1000 fr.<br>- Habitat collectif: 1500 fr.<br><br>Sont considérées comme habitations individuelles des constructions comprenant au maximum deux logements.<br><br><strong>IMPORTANT :</strong> La demande doit être impérativement remise avant le début de la prestation. Une subvention ne peut être accordée pour une prestation en cours (art. 24 loi du 17 novembre 1999 sur les subventions).'
    },
    footer_source: {
        label: 'Footer — Source',
        value: 'Source : Devis CECB — Êta Consult Sàrl'
    },
    prestations_incluses_amo_intro: {
        label: 'AMO — Intro prestations',
        value: 'Notre offre de services prévoit les prestations suivantes :'
    },
    donnees_a_fournir_amo: {
        label: 'AMO — Données à fournir par le client',
        value: 'Données à fournir par le client<br>- Accès aux bâtiments (locaux communs et au moins un appartement)<br>- Plans du bâtiment en format PDF (vues en plan, coupes et élévations)<br>- Relevé des façades au 1/100e<br>- Données de consommation du bâtiment sur les trois dernières années (chauffage et électricité)<br><br>La rémunération comprend tous les services fournis par Êta Consult Sàrl (y compris les dépenses et les frais de déplacement).<br><br>Les accès aux bâtiments sont à garantir en coordination avec nos disponibilités.'
    },
    prestations_non_incluses_amo: {
        label: 'AMO — Prestations non-incluses',
        value: 'Prestations non-incluses :<br>- Établissement ou mise à jour du CECB+ (sauf option choisie en sus)<br>- Honoraires d\'architecte et des autres mandataires (ingénieur civil, thermicien, acousticien, etc.)<br>- Travaux d\'exécution par les entreprises<br>- Prestations au-delà du cahier des charges AMO Vaud (version 4.5_2026)'
    },
    responsabilite_amo: {
        label: 'AMO — Clause de responsabilité',
        value: '<strong>Conditions de la prestation AMO :</strong><br><br>La prestation d\'Assistance à la Maîtrise d\'Ouvrage (AMO) est régie par les articles 394 et suivants du Code des obligations (contrat de mandat).<br><br>L\'AMO s\'engage à tout mettre en œuvre afin d\'atteindre les objectifs convenus mais n\'est lié par <strong>aucune obligation de résultat</strong>. Il exécute certaines prestations pour le compte du Maître d\'Ouvrage et lui remonte les informations pertinentes ; seul le MO a un pouvoir décisionnel sur le choix de la solution à mettre en œuvre.<br><br>L\'AMO est un expert CECB accrédité par l\'État de Vaud. Il <strong>ne représente pas l\'État de Vaud</strong> dans le cadre de ses activités.<br><br>Seuls les projets avec architecte (effectuant les prestations 31 à 53 de la SIA 112) sont éligibles à la subvention AMO.'
    },
    amo_entete_titre: {
        label: 'AMO — Titre de la prestation principale',
        value: 'Prestations d\'Assistance à la Maîtrise d\'Ouvrage — AMO Énergie'
    },
    amo_mention_sia: {
        label: 'AMO — Mention SIA (sous la ligne prix)',
        value: 'Mission partielle de transformation, SIA 102'
    },
    amo_mention_depassement: {
        label: 'AMO — Mention dépassement d\'honoraires',
        value: 'Si des services supplémentaires sont demandés au-delà de la présente portée, les honoraires de Êta Consult Sàrl seront basés sur le taux horaire suivant :<br>- Chef de projet : {taux_horaire_depassement_amo} CHF HT (Catégorie C)'
    },
    amo_responsabilite_cecb_plus: {
        label: 'AMO — Clause non-responsabilité CECB (si MAJ CECB incluse)',
        value: '<strong>Informations importantes et clause de non-responsabilité :</strong><br><br>Les classes CECB sont basées sur une méthode standardisée et simplifiée d\'estimation des besoins énergétiques des bâtiments, appuyés sur des calculs types. La valeur déterminée ne doit pas être entendue comme une valeur absolue et sert uniquement d\'indication à des fins de comparaison avec d\'autres bâtiments.<br><br>Toute responsabilité découlant des déclarations du CECB est exclue (chapitre 11.1 du règlement d\'utilisation).'
    },
    footer_conditions_amo: {
        label: 'Footer — Conditions de paiement (AMO)',
        value: 'Conditions de paiement : factures mensuelles selon l\'avancement des prestations, payables à 30 jours dès date d\'émission.'
    },
    dossier_vd_subvention: {
        label: 'Mise à l\'enquête — Intro dossier de subvention',
        value: 'Demandes de subventions — phase SIA 33. Ensemble des démarches en vue de l\'obtention des subventions selon les conditions d\'éligibilité du Programme Bâtiments 2026 :<br>- Identification des mesures éligibles (M-01 isolation, M-03/05/06/07 production de chaleur renouvelable, IP-14/M-15 bonus enveloppe, IM-07 CECB+, etc.)<br>- Renseignement des formulaires de demande sur la plateforme en ligne : leprogrammebatiments.ch (canton de Vaud)<br>- Récolte des annexes auprès du mandant<br>- Dépôt par voie électronique avant le début des travaux (condition impérative d\'octroi)<br>- Suivi de la décision d\'octroi'
    },
    dossier_vd_non_incluses: {
        label: 'Mise à l\'enquête — Prestations non-incluses',
        value: 'Prestations non-incluses :<br>- Établissement ou mise à jour du CECB / CECB+ (sauf option choisie en sus)<br>- Honoraires d\'architecte et des autres mandataires (ingénieur civil, thermicien, acousticien, etc.)<br>- Travaux d\'exécution par les entreprises'
    },
    dossier_vd_responsabilite: {
        label: 'Mise à l\'enquête — Clause de responsabilité',
        value: '<strong>Conditions de la prestation :</strong><br><br>Êta Consult Sàrl est un expert CECB accrédité par l\'État de Vaud et <strong>ne représente pas l\'État de Vaud</strong> dans le cadre de ses activités. Êta Consult s\'engage à tout mettre en œuvre afin d\'atteindre les objectifs convenus mais n\'est lié par aucune obligation de résultat quant à l\'octroi des autorisations et subventions, qui relèvent de la décision des autorités compétentes.<br><br>Si des services supplémentaires sont demandés au-delà de la présente portée, les honoraires de Êta Consult Sàrl seront basés sur le taux horaire suivant :<br>- Chef de projet : 135 CHF HT (Catégorie C)'
    },
    pb_pj_m01: {
        label: 'Subv. PB — Pièces jointes M-01 Isolation',
        value: 'M-01 — Isolation thermique (façade, toit, murs et sol contre terre)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offres / devis des travaux d\'isolation, détaillant les surfaces et les valeurs U visées<br>- Plans et coupes des éléments isolés<br>- Certificat CECB® Plus (obligatoire dès CHF 10\'000.– de contribution)<br>- Justificatif des surfaces isolées par élément<br>- Le cas échéant : attestation d\'aptitude solaire (toitsolaire.ch) et demande Pronovo séparée si couplage photovoltaïque'
    },
    pb_pj_ip14: {
        label: 'Subv. PB — Pièces jointes IP-14 Bonus enveloppe',
        value: 'IP-14 — Bonus pour l\'efficacité de l\'enveloppe (complément M-01)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Variante CECB® Plus correspondant aux travaux atteignant la classe d\'enveloppe visée (C/B) ou 150 % SIA 380/1 (éd. 2016)<br>- À déposer simultanément avec la mesure M-01, avant le début des travaux'
    },
    pb_pj_m15: {
        label: 'Subv. PB — Pièces jointes M-15 Bonus Minergie',
        value: 'M-15 — Bonus pour l\'atteinte du standard Minergie rénovation (complément M-01)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Justificatif SIA 380/1 (éd. 2016) de la performance globale<br>- Inscription / pré-certification Minergie ou Minergie-P rénovation<br>- À déposer simultanément avec la mesure M-01'
    },
    pb_pj_m02: {
        label: 'Subv. PB — Pièces jointes M-02 Bûches/pellets',
        value: 'M-02 — Chauffage à bûches ou à pellets avec réservoir journalier<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Déclaration de conformité pour les chauffages au bois<br>- Déclaration de performance (poêles à bois)<br>- Garantie de performance SuisseEnergie signée par l\'entreprise spécialisée<br>- Preuve du remplacement d\'un chauffage fossile (mazout / gaz) ou électrique'
    },
    pb_pj_m03: {
        label: 'Subv. PB — Pièces jointes M-03 Bois automatique',
        value: 'M-03 — Chauffage à bois automatique (≤ 70 kW)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Déclaration de conformité pour les chauffages au bois<br>- Garantie de performance SuisseEnergie signée<br>- Calcul de la SRE ou certificat CECB® (pour P > 20 kW)<br>- Preuve du remplacement d\'un chauffage fossile ou électrique'
    },
    pb_pj_m05: {
        label: 'Subv. PB — Pièces jointes M-05 PAC air/eau',
        value: 'M-05 — Pompe à chaleur air/eau (≤ 70 kW)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Garantie de performance SuisseEnergie signée<br>- Attestation PAC système-module (P ≤ 15 kW) ou label de qualité PAC (P > 15 kW)<br>- Certificat CECB® attestant une classe d\'enveloppe A–E (bâtiments avant 2000)<br>- Preuve du remplacement d\'un chauffage fossile ou électrique'
    },
    pb_pj_m06: {
        label: 'Subv. PB — Pièces jointes M-06 PAC sol/eau',
        value: 'M-06 — Pompe à chaleur sol/eau ou eau/eau (≤ 70 kW)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Garantie de performance SuisseEnergie signée<br>- Label de qualité PAC ; pour les sondes géothermiques, label de qualité de l\'entreprise de forage (GSP)<br>- Certificat CECB® attestant une classe d\'enveloppe A–E (bâtiments avant 2000)<br>- Preuve du remplacement d\'un chauffage fossile ou électrique'
    },
    pb_pj_m07: {
        label: 'Subv. PB — Pièces jointes M-07 Raccordement CAD',
        value: 'M-07 — Raccordement à un réseau de chauffage à distance (CAD, ≤ 70 kW)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre / contrat de raccordement au réseau CAD<br>- Attestation de la part renouvelable du réseau (≥ 50 %)<br>- Calcul de la SRE ou certificat CECB® (pour P > 20 kW)<br>- Preuve du remplacement d\'un chauffage fossile ou électrique'
    },
    pb_pj_m08: {
        label: 'Subv. PB — Pièces jointes M-08 Solaire thermique',
        value: 'M-08 — Installation de capteurs solaires thermiques (≤ 70 kW)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Fiche technique des capteurs (certification Solar Keymark)<br>- Schéma de l\'installation'
    },
    pb_pj_m09: {
        label: 'Subv. PB — Pièces jointes M-09 Ventilation',
        value: 'M-09 — Installation de la ventilation dans les habitations<br>Montage de la demande et pièces à fournir par le mandant :<br>- Offre de l\'installateur<br>- Fiche technique du système de ventilation'
    },
    pb_pj_m13: {
        label: 'Subv. PB — Pièces jointes M-13 Rénovation complète CECB',
        value: 'M-13 — Rénovation complète avec certificat CECB®<br>Montage de la demande et pièces à fournir par le mandant :<br>- Certificat CECB® Plus (état initial et variante de rénovation complète)<br>- Offres / devis de l\'ensemble des corps de métier<br>- Plans du projet<br>- Note : mesure non cumulable avec d\'autres mesures (M-01, M-10, M-12, etc.)'
    },
    pb_pj_im07: {
        label: 'Subv. PB — Pièces jointes IM-07 CECB Plus',
        value: 'IM-07 — Subvention pour le CECB® Plus (audit énergétique)<br>Montage de la demande et pièces à fournir par le mandant :<br>- Certificat CECB® Plus publié dans la base CECB® (version « Draft » non admise)<br>- Rapport comprenant l\'état initial et au minimum deux variantes dont une rénovation complète<br>- Justificatif que le bâtiment a été construit avant 2000<br>- L\'offre doit comprendre au moins 1 h de conseil à la restitution'
    }
};

function getTexts() {
    try {
        const saved = JSON.parse(localStorage.getItem(TEXTS_KEY));
        if (!saved) return JSON.parse(JSON.stringify(DEFAULT_TEXTS));
        // Merge with defaults (in case new keys were added)
        const merged = JSON.parse(JSON.stringify(DEFAULT_TEXTS));
        Object.keys(saved).forEach(k => {
            if (merged[k]) merged[k].value = saved[k].value || saved[k];
        });
        return merged;
    } catch (e) {
        return JSON.parse(JSON.stringify(DEFAULT_TEXTS));
    }
}

function getText(key) {
    const texts = getTexts();
    return texts[key] ? texts[key].value : (DEFAULT_TEXTS[key] ? DEFAULT_TEXTS[key].value : '');
}

function renderTextsEditor() {
    const el = document.getElementById('textsEditor');
    const texts = getTexts();
    let html = '';

    Object.keys(texts).forEach(key => {
        const t = texts[key];
        html += `
        <div class="text-block">
            <div class="text-block-header">
                <span class="text-block-title">${t.label}</span>
                <span class="text-block-key">${key}</span>
            </div>
            <textarea id="text_${key}" data-key="${key}">${escapeHtml(t.value)}</textarea>
        </div>`;
    });

    el.innerHTML = html;
}

function saveTexts() {
    const texts = getTexts();
    document.querySelectorAll('#textsEditor textarea').forEach(ta => {
        const key = ta.dataset.key;
        if (texts[key]) texts[key].value = ta.value;
    });
    localStorage.setItem(TEXTS_KEY, JSON.stringify(texts));
    document.getElementById('textsStatus').textContent = 'Textes sauvegardes !';
    setTimeout(() => document.getElementById('textsStatus').textContent = '', 2000);
}

function resetTexts() {
    if (!confirm('Reinitialiser tous les textes aux valeurs par defaut ?')) return;
    localStorage.removeItem(TEXTS_KEY);
    renderTextsEditor();
    document.getElementById('textsStatus').textContent = 'Textes reinitialises';
    setTimeout(() => document.getElementById('textsStatus').textContent = '', 2000);
}

// ==========================================
// LOGGING
// ==========================================
function addLog(msg, type = 'info') {
    const el = document.getElementById('logs');
    const time = new Date().toLocaleTimeString('fr-CH');
    const entry = document.createElement('div');
    entry.className = `log-entry log-${type}`;
    entry.innerHTML = `<span class="log-time">[${time}]</span> ${msg}`;
    el.appendChild(entry);
    el.scrollTop = el.scrollHeight;
}

// ==========================================
// TARIF MANAGEMENT
// ==========================================
const TARIF_LABELS = {
    base_price: { label: 'Prix de base CECB', unit: 'CHF' },
    km_factor_proche: { label: 'Facteur km (< seuil)', unit: '' },
    km_factor_loin: { label: 'Facteur km (>= seuil)', unit: '' },
    km_seuil: { label: 'Seuil distance', unit: 'km' },
    surface_factor_petit: { label: 'Facteur surface (< seuil)', unit: '' },
    surface_factor_grand: { label: 'Facteur surface (>= seuil)', unit: '' },
    surface_seuil: { label: 'Seuil surface', unit: 'm2' },
    plus_factor_petit: { label: 'Facteur Plus (< 160 m2)', unit: 'x' },
    plus_factor_moyen: { label: 'Facteur Plus (160-750 m2)', unit: 'x' },
    plus_factor_grand: { label: 'Facteur Plus (>= 750 m2)', unit: 'x' },
    plus_seuil_petit: { label: 'Seuil Plus petit', unit: 'm2' },
    plus_seuil_grand: { label: 'Seuil Plus grand', unit: 'm2' },
    plus_price_max: { label: 'Prix max CECB Plus', unit: 'CHF' },
    frais_emission_cecb: { label: 'Frais emission CECB', unit: 'CHF' },
    frais_emission_cecb_plus: { label: 'Frais emission CECB Plus', unit: 'CHF' },
    frais_maj_transfert_cecb: { label: 'Transfert du CECB', unit: 'CHF' },
    frais_maj_cecb: { label: 'Frais mise à jour CECB', unit: 'CHF' },
    demande_subvention_cecb_plus: { label: 'Demande subvention IM 07', unit: 'CHF' },
    conseil_restitution_cecb_plus: { label: 'Conseil restitution CECB Plus', unit: 'CHF/h' },
    prix_conseil_incitatif: { label: 'Prix Conseil Incitatif', unit: 'CHF' },
    forfait_normal: { label: 'Forfait Normal', unit: 'CHF' },
    forfait_express: { label: 'Forfait Express', unit: 'CHF' },
    forfait_urgent: { label: 'Forfait Urgent', unit: 'CHF' },
    pct_acompte: { label: 'Acompte', unit: '%' },
    taux_amo_pct: { label: 'AMO — taux forfait (% du Montant B)', unit: '%' },
    taux_horaire_depassement_amo: { label: 'AMO — taux horaire dépassement', unit: 'CHF/h' },
    subv_pb_m13: { label: 'Demande subv. PB — M13 CECB Plus', unit: 'CHF' },
    subv_pb_pac: { label: 'Demande subv. PB — M-05 PAC', unit: 'CHF' },
    subv_pb_bois: { label: 'Demande subv. PB — M-03 chauffage bois', unit: 'CHF' },
    subv_pb_solaire_therm: { label: 'Demande subv. PB — M-06 solaire thermique', unit: 'CHF' },
    subv_pb_reseau_cad: { label: 'Demande subv. PB — M-04 raccordement CAD', unit: 'CHF' },
    maj_cecb_post_travaux: { label: 'Mise à jour CECB après travaux', unit: 'CHF' },
    maj_cecb_post_travaux_rabais_pct: { label: 'MAJ CECB post-travaux — rabais', unit: '%' },
    amo_poids_phase_1: { label: 'AMO poids — Phase 1 Définition objectifs', unit: '%' },
    amo_poids_phase_2: { label: 'AMO poids — Phase 2 Études préliminaires', unit: '%' },
    amo_poids_phase_3: { label: 'AMO poids — Phase 3 Avant-projet', unit: '%' },
    amo_poids_phase_4: { label: 'AMO poids — Phase 4 Projet de l\'ouvrage', unit: '%' },
    amo_poids_phase_5: { label: 'AMO poids — Phase 5 Demande autorisation', unit: '%' },
    amo_poids_phase_6: { label: 'AMO poids — Phase 6 Appel d\'offres', unit: '%' },
    amo_poids_phase_7: { label: 'AMO poids — Phase 7 Demande subvention', unit: '%' },
    amo_poids_phase_8: { label: 'AMO poids — Phase 8 Projet exécution', unit: '%' },
    amo_poids_phase_9: { label: 'AMO poids — Phase 9 Exécution', unit: '%' },
    amo_poids_phase_10: { label: 'AMO poids — Phase 10 Mise en service', unit: '%' },
    amo_reg_seuil_bas: { label: 'AMO régression — seuil bas', unit: 'CHF' },
    amo_reg_seuil_haut: { label: 'AMO régression — seuil haut', unit: 'CHF' },
    amo_reg_coef_max: { label: 'AMO régression — coef au seuil bas', unit: '' },
    amo_reg_coef_min: { label: 'AMO régression — coef au seuil haut', unit: '' },
    // Mise à l'enquête (phase 33) — méthode forfait
    dossier_diren_base: { label: 'Mise à l\'enquête — forfait (base)', unit: 'CHF' },
    dossier_diren_coef: { label: 'Mise à l\'enquête — forfait (coef SRE)', unit: 'CHF/m²' },
    taux_horaire_physbat: { label: 'Physique du bâtiment — taux horaire', unit: 'CHF/h' },
    dossier_complexite_simple: { label: 'Mise à l\'enquête — facteur complexité : simple', unit: 'x' },
    dossier_complexite_moyen: { label: 'Mise à l\'enquête — facteur complexité : moyen', unit: 'x' },
    dossier_complexite_complexe: { label: 'Mise à l\'enquête — facteur complexité : complexe', unit: 'x' },
    // Forfaits de montage du dossier de subvention, par mesure Programme Bâtiment
    pb_dossier_m01: { label: 'Subv. PB — montage M-01 Isolation', unit: 'CHF' },
    pb_dossier_ip14: { label: 'Subv. PB — montage IP-14 Bonus enveloppe', unit: 'CHF' },
    pb_dossier_m15: { label: 'Subv. PB — montage M-15 Bonus Minergie', unit: 'CHF' },
    pb_dossier_m02: { label: 'Subv. PB — montage M-02 Bûches/pellets', unit: 'CHF' },
    pb_dossier_m03: { label: 'Subv. PB — montage M-03 Bois automatique', unit: 'CHF' },
    pb_dossier_m05: { label: 'Subv. PB — montage M-05 PAC air/eau', unit: 'CHF' },
    pb_dossier_m06: { label: 'Subv. PB — montage M-06 PAC sol/eau', unit: 'CHF' },
    pb_dossier_m07: { label: 'Subv. PB — montage M-07 Raccordement CAD', unit: 'CHF' },
    pb_dossier_m08: { label: 'Subv. PB — montage M-08 Solaire thermique', unit: 'CHF' },
    pb_dossier_m09: { label: 'Subv. PB — montage M-09 Ventilation', unit: 'CHF' },
    pb_dossier_m13: { label: 'Subv. PB — montage M-13 Rénovation complète CECB', unit: 'CHF' },
    pb_dossier_im07: { label: 'Subv. PB — montage IM-07 CECB Plus', unit: 'CHF' }
};

// ==========================================
// AMO ÉNERGIE — données standards
// CATEGORIES + TEXT_LIBRARY synchronisés avec l'outil "Variantes CECB+"
// (202603_CECB Assistant/variantes.js)
// ==========================================
const AMO_CATEGORIES = [
    {
        name: 'Enveloppe du bâtiment',
        items: [
            { id: 'toits', label: 'Isolation des toits / plafonds contre extérieur' },
            { id: 'combles', label: 'Isolation des plafonds contre combles non chauffés' },
            { id: 'facades', label: 'Isolation des façades / murs contre extérieur' },
            { id: 'murs_nc', label: 'Isolation des murs contre locaux non chauffés' },
            { id: 'murs_terre', label: 'Isolation des murs contre terrain' },
            { id: 'fenetres', label: 'Remplacement des fenêtres' },
            { id: 'sols_ext', label: 'Isolation des sols contre extérieur' },
            { id: 'sols_nc', label: 'Isolation des sols contre locaux non chauffés' },
            { id: 'sols_terrain', label: 'Isolation des sols contre terrain' },
            { id: 'ponts', label: 'Ponts thermiques' }
        ]
    },
    {
        name: 'Technique du bâtiment',
        items: [
            { id: 'chauffage', label: 'Remplacement du producteur de chaleur' },
            { id: 'ecs', label: 'Remplacement du producteur d\'ECS' },
            { id: 'distrib_chaleur', label: 'Distributeur de chaleur' },
            { id: 'distrib_ecs', label: 'Distribution ECS' },
            { id: 'ventilation', label: 'Système de ventilation' }
        ]
    },
    {
        name: 'Électricité',
        items: [
            { id: 'appareils_elec', label: 'Remplacement des appareils électroniques' },
            { id: 'photovoltaique', label: 'Production d\'électricité / Installation photovoltaïque' }
        ]
    }
];

const AMO_TEXT_LIBRARY = {
    toits: ['Isolation améliorée de la toiture pour limiter les pertes thermiques (U ≤ 0,20 W/m²K) et être éligible aux subventions du Programme Bâtiment de CHF 50.-/m² de surface isolée (M01).', 'Isolation améliorée de la toiture pour limiter les pertes thermiques (U ≤ 0,15 W/m²K) et être éligible aux subventions du Programme Bâtiment de CHF 70.-/m² de surface isolée (M01).', 'Aucune mesure relative aux toits contre extérieur n\'est prise en compte dans le bilan thermique.'],
    combles: ['Isolation améliorée du plancher des combles pour limiter les pertes thermiques (U ≤ 0,25 W/m²K).', 'Isolation améliorée du plancher des combles pour limiter les pertes thermiques (U ≤ 0,20 W/m²K).', 'Isolation améliorée du plancher des combles pour limiter les pertes thermiques (U ≤ 0,15 W/m²K).', 'Aucune mesure relative aux plafonds contre combles non chauffés n\'est prise en compte dans le bilan thermique.'],
    facades: ['Isolation améliorée de la façade pour limiter les pertes thermiques (U ≤ 0,20 W/m²K) et être éligible aux subventions du Programme Bâtiments de CHF 50.-/m² de surface isolée (M01).', 'Isolation améliorée de la façade pour limiter les pertes thermiques (U ≤ 0,15 W/m²K) et être éligible aux subventions du Programme Bâtiments de CHF 70.-/m² de surface isolée (M01).', 'Isolation améliorée de la façade pour limiter les pertes thermiques (U ≤ 0,40 W/m²K). La valeur U n\'étant pas une valeur rénovative, l\'intervention n\'est pas éligible aux subventions.', 'Aucune mesure n\'est prise en compte dans le bilan thermique.'],
    murs_nc: ['Isolation améliorée des murs adjacents aux espaces non chauffés pour limiter les pertes thermiques (U ≤ 0,20 W/m²K).', 'Isolation améliorée des murs adjacents aux espaces non chauffés pour limiter les pertes thermiques (U ≤ 0,25 W/m²K).', 'Aucune mesure n\'est prise en compte dans le bilan thermique.'],
    murs_terre: ['Isolation améliorée des murs du sous-sol en contact avec le terrain pour limiter les pertes thermiques (U ≤ 0,20 W/m²K). Ces travaux ne sont pas éligibles aux subventions du Programme Bâtiments.', 'Isolation améliorée des murs du sous-sol en contact avec le terrain pour limiter les pertes thermiques (U ≤ 0,25 W/m²K). Ces travaux ne sont pas éligibles aux subventions du Programme Bâtiments.', 'Aucune mesure n\'est prise en compte dans le bilan thermique pour les murs en contact avec le terrain.'],
    fenetres: ['Remplacement des fenêtres par des fenêtres avec triple vitrage performant et cadre PVC : Ug=0.7 W/m²K - gp=0.5 - Uf=1.4 W/m²K - Ψg=0.04 W/mK.', 'Aucune mesure n\'est prise en compte dans le bilan thermique.'],
    sols_ext: ['Isolation améliorée des sols contre extérieur pour limiter les pertes thermiques (U ≤ 0,15 W/m²K).', 'Isolation améliorée des sols contre extérieur pour limiter les pertes thermiques (U ≤ 0,20 W/m²K).', 'Aucune mesure n\'est prise en compte dans le bilan thermique.'],
    sols_nc: ['Isolation améliorée du sol contre espace non chauffé (sous dalle) pour limiter les pertes thermiques (U ≤ 0,20 W/m²K).', 'Isolation améliorée du sol contre espace non chauffé (sous dalle) pour limiter les pertes thermiques (U ≤ 0,25 W/m²K).', 'Aucune mesure n\'est prise en compte dans le bilan thermique pour le sol contre espaces non chauffés.'],
    sols_terrain: ['Isolation améliorée du sol enterré contre terrain (sur dalle) pour limiter les pertes thermiques (U ≤ 0,25 W/m²K) et être éligible aux subventions du Programme Bâtiment de CHF 50.-/m² (M01).', 'Isolation améliorée du sol enterré contre terrain (sur dalle) pour limiter les pertes thermiques (U ≤ 0,15 W/m²K) et être éligible aux subventions du Programme Bâtiment de CHF 80.-/m² (M01).', 'Aucune mesure n\'est prise en compte dans le bilan thermique pour le sol enterré contre terrain.'],
    ponts: ['Les ponts thermiques relatifs aux travaux de rénovation ont été pris en compte.', 'En l\'absence d\'isolation, les ponts thermiques sont négligeables.'],
    chauffage: ['Remplacement du système existant au profit de l\'installation d\'un chauffage centralisé PAC air/eau.', 'Remplacement du système existant au profit d\'un raccordement au réseau CAD.', 'Aucune mesure relative au remplacement du producteur de chaleur n\'a été prise en compte dans le bilan thermique.'],
    ecs: ['Couplage de la production d\'eau chaude sanitaire au nouveau système de chauffage.', 'Aucune mesure relative au remplacement du producteur d\'eau chaude sanitaire (ECS) n\'a été prise en compte dans le bilan thermique.', 'Remplacement du boiler électrique par un modèle plus performant ou une production couplée au chauffage.', 'Remplacement du système d\'ECS par un boiler pompe à chaleur indépendant.', 'Remplacement du boiler existant par un système solaire thermique en appoint.', 'Installation d\'un système de production d\'ECS décentralisé.', 'Séparation de la production d\'ECS et du chauffage.'],
    distrib_chaleur: ['Création d\'un système de distribution de chaleur hydraulique par radiateurs.', 'Création d\'un système de distribution de chaleur hydraulique par chauffage au sol.', 'Aucune mesure relative à la distribution de chaleur n\'a été prise en compte dans le bilan thermique.'],
    distrib_ecs: ['Aucune mesure relative à la distribution d\'eau chaude sanitaire (ECS) n\'a été prise en compte dans le bilan thermique.'],
    ventilation: ['Aucune mesure relative à la ventilation n\'a été prise en compte dans le bilan thermique.', 'Installation d\'un système de ventilation simple flux avec récupération de chaleur.', 'Installation d\'un système de ventilation simple flux sans récupération de chaleur.', 'Installation d\'un système de ventilation double flux avec récupération de chaleur centralisée.', 'Installation d\'un système de ventilation double flux sans récupération de chaleur centralisée.', 'Amélioration de la ventilation naturelle par la pose de grilles hygroréglables.', 'Installation d\'un système de ventilation mécanique contrôlée (VMC) simple flux hygroréglable.', 'Aération naturelle suffisante, aucune intervention recommandée.', 'Présence d\'un système de ventilation déjà performant.', 'L\'amélioration de l\'étanchéité impose la mise en place d\'un système de ventilation contrôlée.'],
    appareils_elec: ['Aucune mesure relative au remplacement des appareils électriques n\'a été prise en compte dans le bilan thermique.'],
    photovoltaique: ['Installation d\'un système de panneaux solaires photovoltaïques en ajouté sur la toiture rénovée.', 'Aucune mesure relative à l\'installation photovoltaïque n\'a été prise en compte dans le bilan thermique.']
};

// Libellés courts pour l'affichage dans les dropdowns (synchronisés TEXT_SHORT_LABELS)
const AMO_TEXT_SHORT_LABELS = {
    toits: ['Isolation toiture, U ≤ 0,20 — subv. 50.-/m² (M01)', 'Isolation toiture, U ≤ 0,15 — subv. 70.-/m² (M01)', 'Aucune mesure (toits)'],
    combles: ['Isolation combles, U ≤ 0,25', 'Isolation combles, U ≤ 0,20', 'Isolation combles, U ≤ 0,15', 'Aucune mesure (combles)'],
    facades: ['Isolation façade, U ≤ 0,20 — subv. 50.-/m² (M01)', 'Isolation façade, U ≤ 0,15 — subv. 70.-/m² (M01)', 'Isolation façade, U ≤ 0,40 — non éligible subv.', 'Aucune mesure (façade)'],
    murs_nc: ['Isolation murs non chauffés, U ≤ 0,20', 'Isolation murs non chauffés, U ≤ 0,25', 'Aucune mesure (murs non chauffés)'],
    murs_terre: ['Isolation murs terrain, U ≤ 0,20', 'Isolation murs terrain, U ≤ 0,25', 'Aucune mesure (murs terrain)'],
    fenetres: ['Triple vitrage PVC, Ug=0.7 W/m²K', 'Aucune mesure (fenêtres)'],
    sols_ext: ['Isolation sols ext., U ≤ 0,15', 'Isolation sols ext., U ≤ 0,20', 'Aucune mesure (sols ext.)'],
    sols_nc: ['Isolation sol non chauffé, U ≤ 0,20', 'Isolation sol non chauffé, U ≤ 0,25', 'Aucune mesure (sol non chauffé)'],
    sols_terrain: ['Isolation sol terrain, U ≤ 0,25 — subv. 50.-/m²', 'Isolation sol terrain, U ≤ 0,15 — subv. 80.-/m²', 'Aucune mesure (sol terrain)'],
    ponts: ['Ponts thermiques pris en compte', 'Ponts thermiques négligeables'],
    chauffage: ['PAC air/eau centralisée', 'Raccordement au réseau CAD', 'Aucune mesure (recommandation remplacement)'],
    ecs: ['ECS couplée au nouveau chauffage', 'Aucune mesure (recommandation ECS)', 'Remplacement boiler élec.', 'Boiler PAC indépendant', 'Système solaire thermique', 'Production ECS décentralisée', 'Séparation ECS / chauffage'],
    distrib_chaleur: ['Distribution hydraulique radiateurs', 'Distribution hydraulique chauffage au sol', 'Aucune mesure (vérification conduites)'],
    distrib_ecs: ['Aucune mesure (contrôle conduites ECS)'],
    ventilation: ['Aucune mesure (évaluation ventilation)', 'VMC simple flux avec récup.', 'VMC simple flux sans récup.', 'VMC double flux avec récup.', 'VMC double flux sans récup.', 'Ventilation naturelle améliorée', 'VMC simple flux hygroréglable', 'Aération naturelle suffisante', 'Ventilation existante performante', 'Ventilation contrôlée imposée'],
    appareils_elec: ['Aucune mesure (impact marginal)'],
    photovoltaique: ['Installation PV sur toiture rénovée', 'Aucune mesure (opportunité PV)']
};

// Mapping texte → subvention auto-suggérée (pour auto-cocher la bonne M-XX)
function amoDetectSubvFromText(text) {
    if (!text) return null;
    const s = text.toLowerCase();
    if (s.includes('pac air/eau') || s.includes('pac sol') || s.includes('pompe à chaleur')) return 'm05_pac';
    if (s.includes('cad') || s.includes('chauffage à distance') || s.includes('réseau cad')) return 'm04_cad';
    if (s.includes('pellets') || s.includes('bois automatique') || s.includes('chauffage au bois')) return 'm03_bois';
    if (s.includes('solaire thermique')) return 'm06_solaire';
    return null;
}

const AMO_PHASES = [
    {
        id: 1, key: 'def_objectifs', default: false,
        titre: 'Définition des objectifs',
        livrable: '',
        prestations: [
            'Appel à un architecte.',
            'Aide à l\'identification des aspects légaux en lien avec les travaux énergétiques et leurs implications :',
            '  - Lien avec la LVLEne et RLVLEne',
            '  - LATC (distance aux limites lors de la pose d\'un périphérique)',
            '  - Bruit (entre zones bâtiment, PAC air/eau)',
            '  - Possibilité de forage',
            '  - OPAIR pour bois (zone d\'émission excessive, hauteur cheminée, contrôle d\'émission)',
            '  - Dégazage de citerne',
            '  - Protection du patrimoine, zone ISOS',
            '  - Amiante',
            '  - Radon',
            'Conseil à la recherche d\'une solution de financement :',
            '  - Collaboration avec l\'architecte pour l\'établissement d\'une première enveloppe budgétaire (révision du budget du CECB)',
            '  - Conseils et informations sur les règles principales à connaître',
            'Soutien à l\'architecte lors de la réalisation de la planification des travaux.'
        ]
    },
    {
        id: 2, key: 'etudes_prelim', default: false,
        titre: 'Études préliminaires',
        livrable: 'Concept de rénovation ; avant-projet (CECB+ actualisé) ; demande de subvention AMO ; expression des contraintes et des aides disponibles ; conseil pour la composition d\'une équipe de projet ; budget d\'avant-projet ; planification intentionnelle validée',
        prestations: [
            'Étude de faisabilité et analyse de la solution à mettre en œuvre',
            'Recommandation des différents types de mandataires selon les contraintes et choix du projet (ingénieur thermicien, acousticien, etc.)',
            'Mise à jour du CECB+ avec la variante qui va être mise en œuvre'
        ]
    },
    {
        id: 3, key: 'avant_projet', default: false,
        titre: 'Avant-projet',
        livrable: 'Avant-projet validé',
        prestations: [
            'Conseil au niveau du choix des divers intervenants (professionnels spécialisés et prise en compte de leurs contraintes)',
            'Analyse des coûts du projet',
            'Évaluation du temps nécessaire à la réalisation du projet : révision et affinage du planning'
        ]
    },
    {
        id: 4, key: 'projet_ouvrage', default: false,
        titre: 'Projet de l\'ouvrage',
        livrable: 'Projet validé',
        prestations: [
            'Contrôle de la cohérence des éléments techniques proposés et analyse des composants techniques',
            'Comparaison avec les éléments de l\'avant-projet',
            'Évaluation de l\'implication de toute modification sur le résultat du CECB+'
        ]
    },
    {
        id: 5, key: 'demande_autorisation', default: true,
        titre: 'Demande d\'autorisation',
        livrable: 'Mise à l\'enquête déposée',
        prestations: [
            'Informer le MO des démarches administratives à entreprendre dans le cadre de la réalisation des travaux',
            'Consultation des autorités en vue du dépôt de la mise à l\'enquête partie énergie',
            'Participation à des séances de coordination en vue de la réalisation des documents de mise à l\'enquête (si nécessaire)',
            'Réalisation et conseil en vue de l\'élaboration des documents de mise à l\'enquête pour tout ce qui concerne la partie énergie (travaux énergétiques, amiante, radon, sismique, ECA, bâtiment classé, etc.)'
        ]
    },
    {
        id: 6, key: 'appel_offres', default: true,
        titre: 'Appel d\'offres',
        livrable: 'Retour d\'offre validé ; entreprise choisie ; budget de construction validé',
        prestations: [
            'Conseil concernant les entreprises aptes à soumissionner pour les différents Appels d\'Offres',
            'Proposition des entreprises à soumissionner (3 entreprises par lot)',
            'Relecture d\'offres afin de s\'assurer que les éléments principaux y soient intégrés',
            'Aide pour l\'analyse des retours de soumission',
            'Contrôle de la faisabilité et de la cohérence des éléments techniques proposés, analyse des composants techniques proposés',
            'Comparaison avec les éléments du projet du Maître d\'Ouvrage',
            'Aide au choix des entreprises à mandater',
            'Conseil lors de la mise à jour du budget et de la planification'
        ]
    },
    {
        id: 7, key: 'demande_subvention', default: true,
        titre: 'Demande de subvention',
        livrable: 'Décision de subvention reçue ; objectif défini ; planning intentionnel',
        prestations: [
            'L\'AMO réalise toutes les démarches en vue de l\'obtention des subventions (Programme Bâtiments, aides cantonales LVLEne, primes communales)',
            'Coordination avec l\'architecte et information régulière sur l\'état d\'avancement des démarches',
            'Note : la demande de subvention AMO doit être déposée avant les premières prestations AMO'
        ]
    },
    {
        id: 8, key: 'projet_execution', default: true,
        titre: 'Projet d\'exécution',
        livrable: 'Projet d\'exécution validé ; planning validé',
        prestations: [
            'Séance de lancement du projet avec l\'équipe, discussions sur la faisabilité technique de la solution choisie, mise en évidence des points d\'attention',
            'Vérification de la prise en compte des éléments territoriaux et coordination avec les architectes et ingénieurs',
            'Conseil à l\'architecte au niveau de la réalisation de la planification du chantier (à sa demande)'
        ]
    },
    {
        id: 9, key: 'execution', default: true,
        titre: 'Exécution de l\'ouvrage',
        livrable: 'Projet réalisé',
        prestations: [
            'Participation à un minimum de 2 séances de chantier (exigence du cahier des charges)',
            'Participation et organisation des séances de coordination des interventions (fréquence à définir avec le MO, ou bi-mensuelle pendant les travaux)',
            'Vérification de la conformité de la réalisation avec la loi sur l\'énergie et son règlement d\'application ainsi que les conditions spécifiques des programmes de subventions'
        ]
    },
    {
        id: 10, key: 'mise_en_service', default: true,
        titre: 'Mise en service',
        livrable: 'Projet fonctionnel ; aide financière reçue',
        prestations: [
            'Participation à la réception provisoire par corps d\'état',
            'Suivi de la mise en service et, si nécessaire, contrôle des réalisations des mises en service',
            'Établissement de la liste des réserves par entreprise',
            'Suivi de la levée des réserves',
            'Réception définitive',
            'Réalisation de l\'avis de fin de travaux pour subvention'
        ]
    }
];

const AMO_SUBVENTIONS = [
    { id: 'm13', label: 'M13 : Rénovation globale avec certificat CECB Plus', tarif_key: 'subv_pb_m13', default: true,
      bexio_text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- M13 : Rénovation globale avec certificat CECB Plus' },
    { id: 'm05_pac', label: 'M-05 : PAC air/eau ou sol/eau ≤ 70 kW', tarif_key: 'subv_pb_pac', default: false,
      bexio_text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- M-05 : Pompe à chaleur PAC air/eau ou sol/eau ≤ 70 kW' },
    { id: 'm03_bois', label: 'M-03 : Chauffage à bois automatique ≤ 70 kW', tarif_key: 'subv_pb_bois', default: false,
      bexio_text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- M-03 : Installation de chauffage à bois automatique, puissance cal. ≤ 70 kW' },
    { id: 'm06_solaire', label: 'M-06 : Capteurs solaires thermiques', tarif_key: 'subv_pb_solaire_therm', default: false,
      bexio_text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- M-06 : Capteurs solaires thermiques' },
    { id: 'm04_cad', label: 'M-04 : Raccordement au chauffage à distance (CAD)', tarif_key: 'subv_pb_reseau_cad', default: false,
      bexio_text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- M-04 : Raccordement à un réseau de chauffage à distance (CAD)' }
];

// Mesures du Programme Bâtiments sélectionnables pour le dossier de subvention.
// Chaque mesure = un forfait de montage (tarif_key) + un texte listant les pièces jointes (text_key).
const PB_MESURES = [
    { id: 'm01',  code: 'M-01',  label: 'Isolation thermique (toit, façade, murs, sol contre terre)', tarif_key: 'pb_dossier_m01',  text_key: 'pb_pj_m01' },
    { id: 'ip14', code: 'IP-14', label: 'Bonus efficacité de l\'enveloppe (complément M-01)',          tarif_key: 'pb_dossier_ip14', text_key: 'pb_pj_ip14' },
    { id: 'm15',  code: 'M-15',  label: 'Bonus standard Minergie rénovation (complément M-01)',         tarif_key: 'pb_dossier_m15',  text_key: 'pb_pj_m15' },
    { id: 'm02',  code: 'M-02',  label: 'Chauffage à bûches ou à pellets (réservoir journalier)',       tarif_key: 'pb_dossier_m02',  text_key: 'pb_pj_m02' },
    { id: 'm03',  code: 'M-03',  label: 'Chauffage à bois automatique ≤ 70 kW',                         tarif_key: 'pb_dossier_m03',  text_key: 'pb_pj_m03' },
    { id: 'm05',  code: 'M-05',  label: 'Pompe à chaleur air/eau ≤ 70 kW',                              tarif_key: 'pb_dossier_m05',  text_key: 'pb_pj_m05' },
    { id: 'm06',  code: 'M-06',  label: 'Pompe à chaleur sol/eau ou eau/eau ≤ 70 kW',                   tarif_key: 'pb_dossier_m06',  text_key: 'pb_pj_m06' },
    { id: 'm07',  code: 'M-07',  label: 'Raccordement à un réseau de chauffage (CAD) ≤ 70 kW',          tarif_key: 'pb_dossier_m07',  text_key: 'pb_pj_m07' },
    { id: 'm08',  code: 'M-08',  label: 'Capteurs solaires thermiques ≤ 70 kW',                         tarif_key: 'pb_dossier_m08',  text_key: 'pb_pj_m08' },
    { id: 'm09',  code: 'M-09',  label: 'Installation de ventilation',                                  tarif_key: 'pb_dossier_m09',  text_key: 'pb_pj_m09' },
    { id: 'm13',  code: 'M-13',  label: 'Rénovation complète avec certificat CECB®',                    tarif_key: 'pb_dossier_m13',  text_key: 'pb_pj_m13' },
    { id: 'im07', code: 'IM-07', label: 'Subvention CECB Plus (audit énergétique)',                     tarif_key: 'pb_dossier_im07', text_key: 'pb_pj_im07' }
];

// Mandat « physique du bâtiment » selon le cahier des charges Arphybat (phases SIA 21→62).
// CHAQUE PRESTATION se coche, se chiffre (heures × taux horaire) et peut être mise en option.
// `h` = heures par défaut (éditables) ; `ty` = types de bâtiment où la prestation est recommandée
// (cochée par défaut) — 1 = simple, 2 = moyen, 3 = complexe. La phase n'est qu'un regroupement.
const PHYSBAT_TYPE_LABEL = { 1: 'simple', 2: 'moyen', 3: 'complexe' };
const PHYSBAT_PHASES = [
    { code: '21', key: 'p21', titre: 'Définition des objectifs / stratégie énergétique', livrable: 'Stratégie énergétique et objectifs définis',
      prestations: [
        { t: 'Accompagnement à la définition de la stratégie énergétique sur la base des vecteurs énergétiques locaux', ty: [1, 2, 3], h: 2 },
        { t: 'Définition des obligations légales, objectifs énergétiques et variantes selon la loi cantonale sur l\'énergie (LVLEne/RLVLEne)', ty: [1, 2, 3], h: 2 },
        { t: 'Présentation des labels et accompagnement à leur choix', ty: [2, 3], h: 1 },
        { t: 'Recherche des subventions disponibles', ty: [1, 2, 3], h: 1 },
        { t: 'En cas de rénovation : établissement d\'un CECB® Plus (ou équivalent) et état des lieux de l\'enveloppe thermique', ty: [1, 2, 3], h: 2 }
      ] },
    { code: '22', key: 'p22', titre: 'Études préliminaires', livrable: 'Équipe de mandataires constituée',
      prestations: [
        { t: 'Accompagnement au choix des mandataires (projet complexe avec labellisation)', ty: [2, 3], h: 2 }
      ] },
    { code: '31', key: 'p31', titre: 'Avant-projet', livrable: 'Avant-projet validé',
      prestations: [
        { t: 'Concept énergétique', ty: [1, 2, 3], h: 4 },
        { t: 'Définition de l\'enveloppe thermique', ty: [1, 2, 3], h: 2 },
        { t: 'Recommandation thermique, choix des matériaux et systèmes constructifs', ty: [1, 2, 3], h: 2 },
        { t: 'Recommandation sur le confort thermique (vitrages, protections solaires, inertie)', ty: [1, 2, 3], h: 2 },
        { t: 'Recommandation sur la ventilation (naturelle, mécanique)', ty: [2, 3], h: 2 },
        { t: 'Premiers bilans (énergétiques, énergie grise, etc.)', ty: [2, 3], h: 2 }
      ] },
    { code: '32', key: 'p32', titre: 'Projet de l\'ouvrage', livrable: 'Projet validé',
      prestations: [
        { t: 'Bilan énergétique selon SIA 380/1', ty: [1, 2, 3], h: 4 },
        { t: 'Choix et dimensionnement de l\'isolation', ty: [1, 2, 3], h: 3 },
        { t: 'Calcul / modélisation des ponts thermiques', ty: [2, 3], h: 3 },
        { t: 'Optimisation des vitrages et protections solaires', ty: [2, 3], h: 2 },
        { t: 'Contrôle du confort estival et hivernal (SIA 180, SIA 382)', ty: [2, 3], h: 3 },
        { t: 'Optimisation de la ventilation (naturelle et mécanique)', ty: [3], h: 3 },
        { t: 'Simulations thermiques dynamiques — STD (SIA 382/2)', ty: [3], h: 4 },
        { t: 'Calcul et simulation de la diffusion de vapeur et de l\'hygrométrie (SIA 180)', ty: [3], h: 2 }
      ] },
    { code: '33', key: 'p33', titre: 'Procédure de demande d\'autorisation (mise à l\'enquête)', livrable: 'Mise à l\'enquête déposée',
      prestations: [
        { t: 'Bilan énergétique selon SIA 380/1 en vue de l\'autorisation', ty: [1, 2, 3], h: 4 },
        { t: 'Formulaires justificatifs de mise à l\'enquête EN-VD (EN-VD-2a/2b, 3, 4, 72)', ty: [1, 2, 3], h: 5 },
        { t: 'Concept énergétique pour l\'autorisation de construire (si demandé)', ty: [2, 3], h: 2 },
        { t: 'Échanges avec les autorités (canton et office de certification)', ty: [1, 2, 3], h: 2 },
        { t: 'Demandes de subventions', ty: [1, 2, 3], h: 2 }
      ] },
    { code: '41', key: 'p41', titre: 'Appel d\'offres', livrable: 'Adjudication réalisée',
      prestations: [
        { t: 'Cahier des charges pour les soumissions (partie physique du bâtiment)', ty: [2, 3], h: 2 },
        { t: 'Analyse des offres et aide à l\'adjudication', ty: [2, 3], h: 2 }
      ] },
    { code: '51', key: 'p51', titre: 'Projet d\'exécution', livrable: 'Dossier d\'exécution validé',
      prestations: [
        { t: 'Actualisation du dossier énergétique pour l\'exécution', ty: [1, 2, 3], h: 2 },
        { t: 'Analyse du projet d\'exécution sous l\'angle de la physique du bâtiment', ty: [2, 3], h: 2 },
        { t: 'Analyse des détails de construction', ty: [2, 3], h: 2 }
      ] },
    { code: '52', key: 'p52', titre: 'Exécution', livrable: 'Ouvrage réalisé conforme',
      prestations: [
        { t: 'Suivi de chantier : contrôle des matériaux et validation des systèmes constructifs', ty: [1, 2, 3], h: 4 },
        { t: 'Suivi de l\'étanchéité à l\'air (planification du test Blower Door, analyse des résultats)', ty: [], h: 4 }
      ] },
    { code: '53', key: 'p53', titre: 'Mise en service / achèvement', livrable: 'Avis d\'achèvement déposé',
      prestations: [
        { t: 'Mise à jour du dossier énergétique et compléments', ty: [1, 2, 3], h: 2 },
        { t: 'Avis d\'achèvement des travaux pour subventions', ty: [1, 2, 3], h: 2 },
        { t: 'Test de qualité de l\'air / contrôle des matériaux', ty: [3], h: 3 }
      ] },
    { code: '61', key: 'p61', titre: 'Mise en service (garantie)', livrable: 'Commissioning réalisé',
      prestations: [
        { t: 'Commissioning d\'enveloppe', ty: [2, 3], h: 3 }
      ] },
    { code: '62', key: 'p62', titre: 'Exploitation (suivi 2 ans)', livrable: 'Installations optimisées',
      prestations: [
        { t: 'Accompagnement pour le suivi des 2 premières années de fonctionnement avec optimisation des installations techniques', ty: [2, 3], h: 6 }
      ] }
];

function loadTarifs() {
    const saved = localStorage.getItem('devis_tarifs');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            Object.assign(TARIFS, parsed);
        } catch (e) { /* ignore */ }
    }
}

// Paramètres de calcul regroupés par offre. Chaque clé n'apparaît qu'une fois (groupe « home »).
// `reminders` = clés utilisées par cette offre mais éditables ailleurs → affichées en lecture seule.
const TARIF_GROUPS = [
    { title: 'CECB', keys: ['base_price', 'km_factor_proche', 'km_factor_loin', 'km_seuil', 'surface_factor_petit', 'surface_factor_grand', 'surface_seuil', 'frais_emission_cecb'] },
    { title: 'CECB Plus', note: 'S\'ajoute au prix CECB — voir le groupe « CECB » pour la base de calcul (prix, distance, surface).', keys: ['plus_factor_petit', 'plus_factor_moyen', 'plus_factor_grand', 'plus_seuil_petit', 'plus_seuil_grand', 'plus_price_max', 'frais_emission_cecb_plus', 'demande_subvention_cecb_plus', 'conseil_restitution_cecb_plus', 'pct_acompte'] },
    { title: 'Transfert CECB', keys: ['frais_maj_transfert_cecb', 'frais_maj_cecb'] },
    { title: 'Conseil Incitatif', keys: ['prix_conseil_incitatif'] },
    { title: 'Délai d\'exécution (CECB / CECB+ / Transfert)', keys: ['forfait_normal', 'forfait_express', 'forfait_urgent'] },
    { title: 'AMO Énergie', keys: ['taux_amo_pct', 'taux_horaire_depassement_amo', 'subv_pb_m13', 'subv_pb_pac', 'subv_pb_bois', 'subv_pb_solaire_therm', 'subv_pb_reseau_cad', 'maj_cecb_post_travaux', 'maj_cecb_post_travaux_rabais_pct', 'amo_poids_phase_1', 'amo_poids_phase_2', 'amo_poids_phase_3', 'amo_poids_phase_4', 'amo_poids_phase_5', 'amo_poids_phase_6', 'amo_poids_phase_7', 'amo_poids_phase_8', 'amo_poids_phase_9', 'amo_poids_phase_10', 'amo_reg_seuil_bas', 'amo_reg_seuil_haut', 'amo_reg_coef_max', 'amo_reg_coef_min'], reminders: [{ key: 'frais_maj_cecb', home: 'Transfert CECB' }] },
    { title: 'Physique du bâtiment / Mise à l\'enquête', keys: ['taux_horaire_physbat', 'dossier_diren_base', 'dossier_diren_coef', 'dossier_complexite_simple', 'dossier_complexite_moyen', 'dossier_complexite_complexe', 'pb_dossier_m01', 'pb_dossier_ip14', 'pb_dossier_m15', 'pb_dossier_m02', 'pb_dossier_m03', 'pb_dossier_m05', 'pb_dossier_m06', 'pb_dossier_m07', 'pb_dossier_m08', 'pb_dossier_m09', 'pb_dossier_m13', 'pb_dossier_im07'] }
];

function renderTarifGrid() {
    const grid = document.getElementById('tarifGrid');
    if (!grid) return;
    grid.style.display = 'block';  // les groupes gèrent leur propre sous-grille

    const active = getActiveTarifs();
    const rendered = new Set();
    let html = '';

    const itemHtml = (key) => {
        const meta = TARIF_LABELS[key] || { label: key, unit: '' };
        return `<div class="tarif-item">
            <label for="tarif_${key}">${meta.label}</label>
            <input type="number" id="tarif_${key}" value="${active[key]}" step="any" data-key="${key}">
            <span class="tarif-unit">${meta.unit}</span>
        </div>`;
    };

    TARIF_GROUPS.forEach(g => {
        html += `<div class="tarif-group"><h4 class="tarif-group-title">${g.title}</h4>`;
        if (g.note) html += `<div class="tarif-group-note">${g.note}</div>`;
        html += '<div class="tarif-grid">';
        g.keys.forEach(key => {
            if (!(key in active)) return;
            html += itemHtml(key);
            rendered.add(key);
        });
        (g.reminders || []).forEach(r => {
            if (!(r.key in active)) return;
            const meta = TARIF_LABELS[r.key] || { label: r.key, unit: '' };
            html += `<div class="tarif-item tarif-reminder">
                <label>${meta.label}</label>
                <span class="tarif-reminder-val">${active[r.key]} ${meta.unit}</span>
                <span class="tarif-reminder-home">↗ modifiable dans « ${r.home} »</span>
            </div>`;
        });
        html += '</div></div>';
    });

    // Filet de sécurité : tout paramètre non rattaché à un groupe
    const leftovers = Object.keys(active).filter(k => !rendered.has(k));
    if (leftovers.length) {
        html += `<div class="tarif-group"><h4 class="tarif-group-title">Autres</h4><div class="tarif-grid">`;
        leftovers.forEach(k => { html += itemHtml(k); });
        html += '</div></div>';
    }

    grid.innerHTML = html;

    // Listener: modification → tarifs temporaires en live (uniquement les champs éditables)
    grid.querySelectorAll('input[data-key]').forEach(inp => {
        inp.addEventListener('input', () => {
            const newTarifs = {};
            grid.querySelectorAll('input[data-key]').forEach(i => {
                const v = parseFloat(i.value);
                if (!isNaN(v)) newTarifs[i.dataset.key] = v;
            });
            tempTarifs = Object.assign({}, TARIFS, newTarifs);
            updatePricePreview();
            const cancelBtn = document.getElementById('cancelTempTarifs');
            if (cancelBtn) cancelBtn.style.display = '';
        });
    });
}

function getActiveTarifs() {
    return tempTarifs || TARIFS;
}

function saveTarifs() {
    const oldTarifs = Object.assign({}, TARIFS);

    // Lire les nouvelles valeurs depuis le formulaire
    const newTarifs = {};
    const inputs = document.querySelectorAll('#tarifGrid input[data-key]');
    inputs.forEach(inp => {
        const key = inp.dataset.key;
        const val = parseFloat(inp.value);
        if (!isNaN(val)) newTarifs[key] = val;
    });

    // Enregistrer dans l'historique
    logTarifChange('permanent', oldTarifs, newTarifs);

    // Sauvegarde permanente dans localStorage
    Object.assign(TARIFS, newTarifs);
    localStorage.setItem('devis_tarifs', JSON.stringify(TARIFS));
    tempTarifs = null;
    const cancelBtn = document.getElementById('cancelTempTarifs');
    if (cancelBtn) cancelBtn.style.display = 'none';
    document.getElementById('tarifStatus').textContent = 'Tarifs sauvegardes !';
    addLog('Tarifs mis a jour (permanent)', 'success');

    setTimeout(() => document.getElementById('tarifStatus').textContent = '', 3000);
    updatePricePreview();
    renderTarifHistory();
}

function clearTempTarifs() {
    tempTarifs = null;
    loadTarifs();
    renderTarifGrid();
    updatePricePreview();
    renderTarifHistory();
    addLog('Tarifs temporaires annules', 'info');
}

function resetTarifs() {
    localStorage.removeItem('devis_tarifs');
    tempTarifs = null;
    Object.assign(TARIFS, {
        base_price: 500, km_factor_proche: 0.9, km_factor_loin: 0.7, km_seuil: 25,
        surface_factor_petit: 0.7, surface_factor_grand: 0.6, surface_seuil: 750,
        plus_factor_petit: 3.69, plus_factor_moyen: 2.29, plus_factor_grand: 1.79,
        plus_seuil_petit: 160, plus_seuil_grand: 750, plus_price_max: 1989,
        frais_emission_cecb: 80, frais_emission_cecb_plus: 110, frais_maj_transfert_cecb: 90,
        demande_subvention_cecb_plus: 155, conseil_restitution_cecb_plus: 155, prix_conseil_incitatif: 0,
        forfait_normal: 0, forfait_express: 155, forfait_urgent: 310, pct_acompte: 30
    });
    renderTarifGrid();
    updatePricePreview();
    renderTarifHistory();
    document.getElementById('tarifStatus').textContent = 'Tarifs reinitialises';
    setTimeout(() => document.getElementById('tarifStatus').textContent = '', 2000);
    addLog('Tarifs reinitialises aux valeurs par defaut', 'info');
}

// ==========================================
// TARIF HISTORY
// ==========================================
function logTarifChange(type, oldTarifs, newTarifs) {
    const changes = [];
    for (const key of Object.keys(newTarifs)) {
        const oldVal = oldTarifs[key];
        const newVal = newTarifs[key];
        if (oldVal !== newVal) {
            const meta = TARIF_LABELS[key] || { label: key, unit: '' };
            changes.push({ key, label: meta.label, old: oldVal, new: newVal, unit: meta.unit });
        }
    }
    if (changes.length === 0) return;

    const session = typeof getSession === 'function' ? getSession() : null;
    const entry = {
        date: new Date().toISOString(),
        user: session ? session.email : 'inconnu',
        type,
        changes
    };

    let history = [];
    try { history = JSON.parse(localStorage.getItem(TARIF_HISTORY_KEY)) || []; } catch (e) { /* ignore */ }
    history.unshift(entry);
    if (history.length > 50) history = history.slice(0, 50);
    localStorage.setItem(TARIF_HISTORY_KEY, JSON.stringify(history));
}

function renderTarifHistory() {
    const el = document.getElementById('tarifHistory');
    if (!el) return;

    // Afficher/masquer le bouton d'annulation des tarifs temporaires
    const cancelBtn = document.getElementById('cancelTempTarifs');
    if (cancelBtn) cancelBtn.style.display = tempTarifs ? '' : 'none';

    let history = [];
    try { history = JSON.parse(localStorage.getItem(TARIF_HISTORY_KEY)) || []; } catch (e) { /* ignore */ }

    if (history.length === 0) {
        el.innerHTML = '<div style="color:#708090;font-size:13px;padding:8px 0">Aucune modification enregistree</div>';
        return;
    }

    let html = '<table class="history-table" style="font-size:12px"><thead><tr>';
    html += '<th>Date</th><th>Type</th><th>Modifications</th><th></th>';
    html += '</tr></thead><tbody>';

    history.slice(0, 20).forEach((entry, idx) => {
        const date = new Date(entry.date).toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const badgeClass = entry.type === 'temporaire' ? 'badge-sm badge-conseil' : 'badge-sm badge-cecb';
        const changesHtml = entry.changes.map(c => `${c.label}: ${c.old} -> ${c.new} ${c.unit || ''}`).join('<br>');
        html += `<tr>`;
        html += `<td>${date}</td>`;
        html += `<td><span class="${badgeClass}">${entry.type}</span></td>`;
        html += `<td>${changesHtml}</td>`;
        html += `<td><button onclick="deleteTarifHistoryEntry(${idx})" style="background:none;border:none;color:#36454f;cursor:pointer;font-size:14px" title="Supprimer">✕</button></td>`;
        html += `</tr>`;
    });

    html += '</tbody></table>';
    el.innerHTML = html;
}

function deleteTarifHistoryEntry(idx) {
    let history = [];
    try { history = JSON.parse(localStorage.getItem(TARIF_HISTORY_KEY)) || []; } catch (e) { /* ignore */ }
    history.splice(idx, 1);
    localStorage.setItem(TARIF_HISTORY_KEY, JSON.stringify(history));
    renderTarifHistory();
}

// ==========================================
// SWISSTOPO ADDRESS AUTOCOMPLETE
// ==========================================
function setupAutocomplete(inputId, sugBoxId, type) {
    const input = document.getElementById(inputId);
    const sugBox = document.getElementById(sugBoxId);

    input.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        const q = input.value.trim();
        if (q.length < 3) { sugBox.classList.remove('open'); return; }

        searchTimeout = setTimeout(async () => {
            try {
                const url = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(q)}&type=locations&origins=address&limit=8&sr=4326`;
                const res = await fetch(url);
                const data = await res.json();

                sugBox.innerHTML = '';
                if (!data.results || data.results.length === 0) {
                    sugBox.classList.remove('open');
                    return;
                }

                data.results.forEach(r => {
                    const attrs = r.attrs;
                    const label = attrs.label.replace(/<[^>]*>/g, '');
                    const div = document.createElement('div');
                    div.className = 'sug-item';
                    div.innerHTML = `<div>${label}</div>`;
                    div.addEventListener('click', () => {
                        selectAddress(attrs, type);
                        sugBox.classList.remove('open');
                    });
                    sugBox.appendChild(div);
                });
                sugBox.classList.add('open');
            } catch (err) {
                addLog(`Erreur recherche: ${err.message}`, 'error');
            }
        }, 300);
    });

    // Close suggestions on outside click
    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !sugBox.contains(e.target)) {
            sugBox.classList.remove('open');
        }
    });
}

function selectAddress(attrs, type) {
    // Parse label: "Rue du Port 15 <b>1180 Rolle</b>" → street, NPA, city
    const cleanLabel = attrs.label.replace(/<[^>]*>/g, '');
    // detail format: "rue du port 15 1180 rolle 5861 rolle ch vd"
    // label format: "Rue du Port 15 1180 Rolle"
    // Extract NPA (4-digit Swiss postal code) from the clean label
    const npaMatch = cleanLabel.match(/\b(\d{4})\b/);
    let street, zip, city;

    if (npaMatch) {
        const npaIndex = cleanLabel.indexOf(npaMatch[1]);
        street = cleanLabel.substring(0, npaIndex).trim();
        const afterNpa = cleanLabel.substring(npaIndex + 4).trim();
        zip = npaMatch[1];
        city = afterNpa;
    } else {
        street = cleanLabel.split(',')[0].trim();
        zip = '';
        city = '';
    }

    document.getElementById(`rue_${type}`).value = street;
    document.getElementById(`npa_${type}`).value = zip;
    document.getElementById(`localite_${type}`).value = city;

    addLog(`Adresse ${type}: ${street}, ${zip} ${city}`, 'success');

    // If "identical" is checked, also fill building
    if (type === 'facturation' && document.getElementById('adresse_identique').checked) {
        document.getElementById('rue_batiment').value = street;
        document.getElementById('npa_batiment').value = zip;
        document.getElementById('localite_batiment').value = city;
        fetchBuildingData(street, zip, city, attrs.y, attrs.x);
    }

    if (type === 'batiment') {
        fetchBuildingData(street, zip, city, attrs.y, attrs.x);
    }
}

// ==========================================
// REGBL BUILDING DATA
// ==========================================
function openMaps3D() {
    const identique = document.getElementById('adresse_identique').checked;
    const street = (identique ? document.getElementById('rue_facturation').value : document.getElementById('rue_batiment').value).trim();
    const npa = (identique ? document.getElementById('npa_facturation').value : document.getElementById('npa_batiment').value).trim();
    const city = (identique ? document.getElementById('localite_facturation').value : document.getElementById('localite_batiment').value).trim();

    if (!street || !npa || !city) {
        addLog('Adresse du batiment incomplete', 'warning');
        return;
    }
    const query = encodeURIComponent(`${street}, ${npa} ${city}, Suisse`);
    const url = `https://earth.google.com/web/search/${query}`;
    window.open(url, '_blank', 'noopener');
    addLog(`Ouverture vue 3D: ${street}, ${npa} ${city}`, 'info');
}

function displayRegBL() {
    const identique = document.getElementById('adresse_identique').checked;
    const street = (identique ? document.getElementById('rue_facturation').value : document.getElementById('rue_batiment').value).trim();
    const npa = (identique ? document.getElementById('npa_facturation').value : document.getElementById('npa_batiment').value).trim();
    const city = (identique ? document.getElementById('localite_facturation').value : document.getElementById('localite_batiment').value).trim();

    if (!street || !npa || !city) {
        addLog('Adresse du batiment incomplete', 'warning');
        return;
    }
    fetchBuildingData(street, npa, city);
}

async function fetchBuildingData(street, npa, city, easting, northing) {
    addLog('Recherche RegBL en cours...', 'info');

    try {
        // First try: search address to get precise coordinates
        const searchUrl = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(street + ' ' + npa + ' ' + city)}&type=locations&origins=address&limit=1&sr=2056`;
        const searchRes = await fetch(searchUrl);
        const searchData = await searchRes.json();

        let e, n;
        if (searchData.results && searchData.results.length > 0) {
            e = searchData.results[0].attrs.y; // easting LV95
            n = searchData.results[0].attrs.x; // northing LV95
        } else if (easting && northing) {
            // Fallback to WGS84 coords (need conversion, use as-is with SR=4326)
            addLog('Coordonnees approximatives utilisees', 'warning');
            e = easting;
            n = northing;
        } else {
            addLog('Batiment non trouve dans le RegBL', 'warning');
            return;
        }

        // RegBL identify
        const identifyUrl = `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=${e},${n}&geometryType=esriGeometryPoint&mapExtent=0,0,100,100&imageDisplay=100,100,100&tolerance=10&layers=all:ch.bfs.gebaeude_wohnungs_register&sr=2056&returnGeometry=false`;
        const identifyRes = await fetch(identifyUrl);
        const identifyData = await identifyRes.json();

        if (!identifyData.results || identifyData.results.length === 0) {
            addLog('Aucune donnee RegBL trouvee', 'warning');
            updateBuildingDisplay(null);
            return;
        }

        const bldg = identifyData.results[0].attributes;
        buildingData = {
            egid: bldg.egid || '—',
            garea: bldg.garea || 0,
            gastw: bldg.gastw || 2,
            gbauj: bldg.gbauj || '—',
            gbaup: bldg.gbaup || '—',
            gklas: bldg.gklas || '—',
            gebnr: bldg.gebnr || '—',
            lparz: bldg.lparz || '—',
            strname_deinr: bldg.strname_deinr || street,
            dplzname: bldg.dplzname || `${npa} ${city}`,
            ganzwhg: bldg.ganzwhg || '—',
            gebf: bldg.gebf || 0
        };

        // Update floors from RegBL
        document.getElementById('nombre_etages').value = buildingData.gastw;
        addLog(`RegBL: EGID ${buildingData.egid}, ${buildingData.gastw} etages, ${buildingData.garea} m2`, 'success');
        updateBuildingDisplay(buildingData);
        updatePricePreview();

        // Calculer la distance via Google Maps (async, met a jour le preview)
        fetchDistance(street, npa, city);
    } catch (err) {
        addLog(`Erreur RegBL: ${err.message}`, 'error');
    }
}

function updateBuildingDisplay(data) {
    const el = document.getElementById('buildingData');
    if (!data) {
        el.innerHTML = '<div class="price-placeholder">Aucune donnee RegBL disponible</div>';
        return;
    }

    el.innerHTML = `
        <div class="building-grid">
            <div class="building-item"><span class="building-label">EGID</span><span class="building-value">${data.egid}</span></div>
            <div class="building-item"><span class="building-label">Surface sol</span><span class="building-value">${data.garea} m2</span></div>
            <div class="building-item"><span class="building-label">Etages</span><span class="building-value">${data.gastw}</span></div>
            <div class="building-item"><span class="building-label">Annee</span><span class="building-value">${data.gbauj}</span></div>
            <div class="building-item"><span class="building-label">Logements</span><span class="building-value">${data.ganzwhg}</span></div>
            <div class="building-item"><span class="building-label">Parcelle</span><span class="building-value">${data.lparz}</span></div>
        </div>
    `;
}

// ==========================================
// GOOGLE MAPS DISTANCE
// ==========================================
let distanceFetchFailed = false; // true si la distance n'a pas pu être récupérée

async function fetchDistance(street, npa, city, retries = 2) {
    const destination = `${street}, ${npa} ${city}, Suisse`;
    const origin = 'Route de l\'Hôpital 16b, 1180 Rolle, Suisse';
    const params = new URLSearchParams({ origins: origin, destinations: destination });

    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            if (attempt > 0) {
                addLog(`Retry distance (${attempt}/${retries})...`, 'info');
                await new Promise(r => setTimeout(r, 1000 * attempt));
            }
            const res = await fetch(`/api/distance?${params}`);
            const data = await res.json();

            if (data.distance_km !== undefined) {
                cachedDistanceKm = data.distance_km;
                distanceFetchFailed = false;
                addLog(`Distance Google Maps: ${cachedDistanceKm} km (${data.duration || ''})`, 'success');
                updatePricePreview();
                return;
            } else {
                addLog(`Distance non disponible: ${data.error || 'erreur inconnue'}`, 'warning');
            }
        } catch (err) {
            if (attempt < retries) continue;
            addLog(`Erreur calcul distance: ${err.message}`, 'warning');
        }
    }
    distanceFetchFailed = true;
    updatePricePreview();
}

// ==========================================
// PRICING CALCULATOR
// ==========================================
function getCoefficient(value) {
    const map = {
        'Non chauffe ou inexistant': 0,
        'Partiellement chauffe 50%': 0.5,
        'Chauffe 30%': 0.3,
        'Chauffe': 1
    };
    return map[value] || 0;
}

function getForfaitExecution(delai) {
    const t = getActiveTarifs();
    if (delai.includes('Express')) return t.forfait_express;
    if (delai.includes('Urgent')) return t.forfait_urgent;
    return t.forfait_normal;
}

// SRE (surface de référence énergétique). Si une SRE est saisie manuellement (ex. issue du
// CECB+), elle prime. Sinon, estimation = étages équiv. × surface au sol RegBL (comme le CECB).
function computeSre() {
    const manual = parseFloat(document.getElementById('dossier_sre')?.value);
    if (manual && manual > 0) return manual;
    const gastw = parseInt(document.getElementById('nombre_etages').value) || 2;
    const sousSol = document.getElementById('sous_sol').value;
    const combles = document.getElementById('combles').value;
    const garea = buildingData ? (buildingData.garea || 0) : 0;
    return (gastw + getCoefficient(sousSol) + getCoefficient(combles)) * garea;
}

// Facteur de complexité du bâtiment (Arphybat : simple / moyen / complexe) appliqué au forfait de mise à l'enquête.
function getDossierComplexFactor() {
    const t = getActiveTarifs();
    const sel = document.getElementById('dossier_complexite');
    const val = sel ? sel.value : 'moyen';
    if (val === 'simple') return t.dossier_complexite_simple;
    if (val === 'complexe') return t.dossier_complexite_complexe;
    return t.dossier_complexite_moyen;
}

// AMO — calcul du taux effectif
// Formule : taux_base × (Σ poids phases cochées / 100%) × coef_régression(MontantB)
//   - base 7% = configuration "phases post-CECB+ (5,6,8,9,10) cochées"
//   - poids phases 5,6,8,9,10 = 12+23+11+38+16 = 100% (→ taux_base)
//   - poids phases 1,2,3,4,7 = extras additifs (8+15+15+8+8 = 54%)
//   - régression linéaire continue sur Montant B : coef_max au seuil_bas, coef_min au seuil_haut
function computeAmoRate() {
    const t = getActiveTarifs();
    const baseRate = parseFloat(document.getElementById('amo_taux_pct')?.value) || t.taux_amo_pct;

    // Somme des poids des phases cochées
    let sumWeights = 0;
    AMO_PHASES.forEach(p => {
        const el = document.getElementById(`amo_phase_${p.key}`);
        if (el && el.checked) sumWeights += (t[`amo_poids_phase_${p.id}`] || 0);
    });
    const phaseFactor = sumWeights / 100;

    // Coefficient de régression linéaire continue sur Montant B
    const montantB = parseFloat(document.getElementById('amo_montant_b')?.value) || 0;
    const sBas = t.amo_reg_seuil_bas;
    const sHaut = t.amo_reg_seuil_haut;
    const cMax = t.amo_reg_coef_max;
    const cMin = t.amo_reg_coef_min;
    let regCoef;
    if (montantB <= sBas) regCoef = cMax;
    else if (montantB >= sHaut) regCoef = cMin;
    else regCoef = cMax - ((montantB - sBas) / (sHaut - sBas)) * (cMax - cMin);

    const effectiveRate = baseRate * phaseFactor * regCoef;
    return {
        baseRate,          // ex: 7
        sumWeights,        // ex: 100 (phases 5,6,8,9,10) ou 154 (toutes)
        phaseFactor,       // ex: 1.0 ou 1.54
        regCoef,           // ex: 1.0 (petit projet), 0.65 (gros projet)
        effectiveRate,     // ex: 7.00, 10.78, 4.55...
        montantB
    };
}

function calculatePricing() {
    const t = getActiveTarifs();
    const type = document.getElementById('type_certificat').value;
    const gastw = parseInt(document.getElementById('nombre_etages').value) || 2;
    const sousSol = document.getElementById('sous_sol').value;
    const combles = document.getElementById('combles').value;
    const delai = document.getElementById('delai').value;
    const garea = buildingData ? (buildingData.garea || 0) : 0;

    if (type === 'Conseil Incitatif') {
        return { type, total: 0, lines: [{ label: 'Conseil Incitatif', value: 'Gratuit' }] };
    }

    if (type === 'Mandat Physique Batiment') {
        const taux = t.taux_horaire_physbat;
        const maeForfait = getMaeMethode() === 'forfait';
        const sre = computeSre();
        const cf = getDossierComplexFactor();
        const lines = [];
        let total = 0;
        PHYSBAT_PHASES.forEach(p => {
            const isMae = p.code === '33';
            // Mise à l'enquête (phase 33) en méthode forfait : un seul forfait si ≥ 1 prestation cochée
            if (isMae && maeForfait) {
                const anyChecked = p.prestations.some((pr, i) => document.getElementById(`pbpr_${p.key}_${i}`)?.checked);
                if (anyChecked) {
                    const prix = Math.round((t.dossier_diren_base + t.dossier_diren_coef * sre) * cf);
                    lines.push({ label: `Phase 33 — Mise à l'enquête (forfait SRE)`, value: `${prix} CHF` });
                    total += prix;
                }
            } else {
                // Une ligne par prestation cochée (heures × taux)
                p.prestations.forEach((pr, i) => {
                    const cb = document.getElementById(`pbpr_${p.key}_${i}`);
                    if (!cb || !cb.checked) return;
                    const h = parseFloat(document.getElementById(`pbprh_${p.key}_${i}`)?.value) || 0;
                    if (h <= 0) return;
                    const opt = document.getElementById(`pbpropt_${p.key}_${i}`)?.checked;
                    const prix = Math.round(h * taux);
                    lines.push({ label: `P${p.code} — ${pr.t} (${h} h)${opt ? ' (option)' : ''}`, value: `${prix} CHF${opt ? ' *' : ''}` });
                    if (!opt) total += prix;
                });
            }
            // Mesures de subvention (Programme Bâtiment) rattachées à la phase 33
            if (isMae) {
                PB_MESURES.forEach(m => {
                    const mcb = document.getElementById(`pb_m_${m.id}`);
                    if (!mcb || !mcb.checked) return;
                    const prix = t[m.tarif_key] || 0;
                    lines.push({ label: `Subv. ${m.code} — montage demande`, value: `${prix} CHF` });
                    total += prix;
                });
            }
        });
        return { type, total, lines };
    }

    if (type === 'AMO Energie') {
        const lines = [];
        const montantB = parseFloat(document.getElementById('amo_montant_b')?.value) || 0;
        const br = computeAmoRate();
        let total = 0;
        // Une ligne billable par phase cochée
        AMO_PHASES.forEach(p => {
            const cb = document.getElementById(`amo_phase_${p.key}`);
            if (!cb || !cb.checked) return;
            const optEl = document.getElementById(`amo_phase_opt_${p.key}`);
            const isOptional = optEl && optEl.checked;
            const weight = t[`amo_poids_phase_${p.id}`] || 0;
            const phaseAmount = Math.round(montantB * br.baseRate / 100 * weight / 100 * br.regCoef);
            const suffix = isOptional ? ' (optionnelle)' : '';
            lines.push({ label: `Phase ${p.id} — ${p.titre}${suffix}`, value: `${phaseAmount} CHF${isOptional ? ' *' : ''}` });
            if (!isOptional) total += phaseAmount;
        });
        // Subventions : listées dans phase 7 (non facturées séparément en option B)
        // MAJ CECB après travaux
        const majEl = document.getElementById('amo_maj_cecb');
        if (majEl && majEl.checked) {
            lines.push({ label: 'Frais plateforme CECB', value: `${t.frais_maj_cecb} CHF` });
            total += t.frais_maj_cecb;
            const rabais = parseFloat(document.getElementById('amo_maj_cecb_rabais')?.value) || 0;
            const prixMaj = Math.round(t.maj_cecb_post_travaux * (1 - rabais / 100));
            lines.push({ label: `MAJ rapport CECB (rabais ${rabais}%)`, value: `${prixMaj} CHF` });
            total += prixMaj;
        }
        return { type, total, lines };
    }

    // Equivalent floors & surface
    const etEq = gastw + getCoefficient(sousSol) + getCoefficient(combles);
    const sEq = etEq * garea;

    // Distance Google Maps (mise a jour async via fetchDistance)
    const distKm = cachedDistanceKm;

    // CECB price
    const kmFactor = distKm < t.km_seuil ? t.km_factor_proche : t.km_factor_loin;
    const surfFactor = sEq < t.surface_seuil ? t.surface_factor_petit : t.surface_factor_grand;
    const cecbPrice = Math.round(t.base_price + (distKm * kmFactor) + (sEq * surfFactor));

    const lines = [];
    const isTransfert = type === 'Transfert CECB';
    const isPlusTransfert = type === 'CECB Plus Transfert';

    // CECB Plus avec transfert
    if (isPlusTransfert) {
        const rabaisEl = document.getElementById('rabais_transfert');
        const rabaisPct = rabaisEl ? (parseFloat(rabaisEl.value) || 0) : 0;
        const prixReduit = Math.round(cecbPrice * (1 - rabaisPct / 100));
        lines.push({ label: `Transfert CECB (Seq: ${Math.round(sEq)} m2, -${rabaisPct}%)`, value: `${prixReduit} CHF` });
        lines.push({ label: 'Transfert du CECB', value: `${t.frais_maj_transfert_cecb} CHF` });
        lines.push({ label: 'Frais de mise à jour CECB', value: `${t.frais_maj_cecb} CHF` });
        let total = prixReduit + t.frais_maj_transfert_cecb + t.frais_maj_cecb;

        // Plus basé sur cecbPrice brut (avant rabais)
        let plusFactor;
        if (sEq < t.plus_seuil_petit) plusFactor = t.plus_factor_petit;
        else if (sEq < t.plus_seuil_grand) plusFactor = t.plus_factor_moyen;
        else plusFactor = t.plus_factor_grand;

        const plusPrice = Math.min(t.plus_price_max, Math.round(cecbPrice * plusFactor));
        lines.push({ label: `CECB Plus (x${plusFactor})`, value: `${plusPrice} CHF` });
        total += plusPrice;

        lines.push({ label: 'Frais emission CECB Plus', value: `${t.frais_emission_cecb_plus} CHF` });
        total += t.frais_emission_cecb_plus;

        const subvEl = document.getElementById('inclure_subvention');
        if (subvEl && subvEl.checked) {
            lines.push({ label: 'Demande subvention IM-07', value: `${t.demande_subvention_cecb_plus} CHF` });
            total += t.demande_subvention_cecb_plus;
        }

        const conseilPrice = 1.5 * t.conseil_restitution_cecb_plus;
        lines.push({ label: 'Conseil restitution (1.5h)', value: `${conseilPrice} CHF` });
        total += conseilPrice;

        const forfait = getForfaitExecution(delai);
        if (forfait > 0) {
            lines.push({ label: `Forfait ${delai.split('(')[0].trim()}`, value: `${forfait} CHF` });
            total += forfait;
        }
        return { type, total, lines };
    }

    if (isTransfert) {
        const rabaisEl = document.getElementById('rabais_transfert');
        const rabaisPct = rabaisEl ? (parseFloat(rabaisEl.value) || 0) : 0;
        const prixReduit = Math.round(cecbPrice * (1 - rabaisPct / 100));
        lines.push({ label: `Transfert CECB (Seq: ${Math.round(sEq)} m2, -${rabaisPct}%)`, value: `${prixReduit} CHF` });
        lines.push({ label: 'Transfert du CECB', value: `${t.frais_maj_transfert_cecb} CHF` });
        let total = prixReduit + t.frais_maj_transfert_cecb;

        const forfait = getForfaitExecution(delai);
        if (forfait > 0) {
            lines.push({ label: `Forfait ${delai.split('(')[0].trim()}`, value: `${forfait} CHF` });
            total += forfait;
        }
        return { type, total, lines };
    }

    lines.push({ label: `CECB (Seq: ${Math.round(sEq)} m2)`, value: `${cecbPrice} CHF` });
    lines.push({ label: 'Frais emission CECB', value: `${t.frais_emission_cecb} CHF` });

    let total = cecbPrice + t.frais_emission_cecb;

    // CECB Plus
    if (type === 'CECB Plus') {
        let plusFactor;
        if (sEq < t.plus_seuil_petit) plusFactor = t.plus_factor_petit;
        else if (sEq < t.plus_seuil_grand) plusFactor = t.plus_factor_moyen;
        else plusFactor = t.plus_factor_grand;

        const plusPrice = Math.min(t.plus_price_max, Math.round(cecbPrice * plusFactor));
        lines.push({ label: `CECB Plus (x${plusFactor})`, value: `${plusPrice} CHF` });
        total += plusPrice;

        // Frais emission CECB Plus
        lines.push({ label: 'Frais emission CECB Plus', value: `${t.frais_emission_cecb_plus} CHF` });
        total += t.frais_emission_cecb_plus;

        // Subvention IM-07
        const subvEl = document.getElementById('inclure_subvention');
        if (subvEl && subvEl.checked) {
            lines.push({ label: 'Demande subvention IM-07', value: `${t.demande_subvention_cecb_plus} CHF` });
            total += t.demande_subvention_cecb_plus;
        }

        // Conseil restitution
        const conseilPrice = 1.5 * t.conseil_restitution_cecb_plus;
        lines.push({ label: 'Conseil restitution (1.5h)', value: `${conseilPrice} CHF` });
        total += conseilPrice;
    }

    // Forfait execution
    const forfait = getForfaitExecution(delai);
    if (forfait > 0) {
        lines.push({ label: `Forfait ${delai.split('(')[0].trim()}`, value: `${forfait} CHF` });
        total += forfait;
    }

    return { type, total, lines };
}

function updatePricePreview() {
    const el = document.getElementById('pricePreview');
    const pricing = calculatePricing();

    if (pricing.type === 'Conseil Incitatif') {
        el.innerHTML = `
            <div class="price-line">
                <span class="price-label">Conseil Incitatif</span>
                <span class="price-badge badge-conseil">Gratuit</span>
            </div>
        `;
        return;
    }

    const badgeClass = pricing.type === 'CECB Plus' ? 'badge-plus' : 'badge-cecb';

    let html = '';
    if (tempTarifs) {
        html += `<div style="margin-bottom:8px;padding:6px 10px;background:#d3d3d3;border:1px solid #708090;border-radius:6px;font-size:12px;color:#36454f;font-weight:700">&#9888; Tarifs temporaires actifs — prochain devis uniquement <button onclick="clearTempTarifs()" style="margin-left:8px;font-size:11px;padding:2px 8px;border:1px solid #36454f;border-radius:3px;background:#fff;color:#36454f;cursor:pointer">Annuler</button></div>`;
    }
    html += `<div style="margin-bottom:8px"><span class="price-badge ${badgeClass}">${pricing.type}</span></div>`;
    // Liste des lignes dans un conteneur scrollable (les totaux restent visibles dessous)
    html += '<div class="price-lines">';
    pricing.lines.forEach(l => {
        html += `<div class="price-line"><span class="price-label">${l.label}</span><span class="price-value">${l.value}</span></div>`;
    });
    html += '</div>';
    html += `<div class="price-total"><span>Total HT</span><span>${pricing.total} CHF</span></div>`;
    const tva = Math.round(pricing.total * 8.1) / 100;
    const ttc = Math.round((pricing.total + tva) * 100) / 100;
    html += `<div class="price-line" style="font-size:12px;color:#708090;margin-top:2px"><span class="price-label">TVA 8.1%</span><span class="price-value">${tva.toFixed(2)} CHF</span></div>`;
    html += `<div class="price-total" style="margin-top:2px"><span>Total TTC</span><span>${ttc.toFixed(2)} CHF</span></div>`;

    const isAmo = pricing.type === 'AMO Energie';
    const isPhysbat = pricing.type === 'Mandat Physique Batiment';
    if (isPhysbat) {
        // Prix à l'heure / forfait SRE — ni la distance ni la surface RegBL n'entrent dans le calcul
    } else if (!isAmo) {
        if (!buildingData || !buildingData.garea) {
            html += `<div style="margin-top:8px;font-size:12px;color:#708090">Surface inconnue — prix indicatif (base uniquement)</div>`;
        }
        if (distanceFetchFailed || (buildingData && cachedDistanceKm === 0)) {
            html += `<div style="margin-top:8px;font-size:12px;color:#36454f;font-weight:700">&#9888; Distance non disponible — prix sans frais de deplacement</div>`;
        }
    } else {
        // Breakdown AMO — base × phases × régression
        const br = computeAmoRate();
        html += `
            <div style="margin-top:10px;padding:8px 10px;background:#fafafa;border:1px solid #d3d3d3;border-radius:6px;font-size:12px;color:#36454f">
                <div style="font-weight:700;margin-bottom:4px">Décomposition taux AMO</div>
                <div style="display:flex;justify-content:space-between"><span>Taux de base</span><span>${br.baseRate.toFixed(2)}%</span></div>
                <div style="display:flex;justify-content:space-between"><span>Σ poids phases cochées</span><span>${br.sumWeights}% (×${br.phaseFactor.toFixed(2)})</span></div>
                <div style="display:flex;justify-content:space-between"><span>Coef. régression (Montant B)</span><span>×${br.regCoef.toFixed(3)}</span></div>
                <div style="display:flex;justify-content:space-between;margin-top:2px;font-weight:700;border-top:1px solid #d3d3d3;padding-top:2px"><span>Taux effectif</span><span>${br.effectiveRate.toFixed(2)}%</span></div>
            </div>`;
    }

    el.innerHTML = html;
}

// ==========================================
// BEXIO API
// ==========================================
async function bexioRequest(method, endpoint, body = null) {
    const url = getBexioUrl(endpoint);
    const opts = {
        method,
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json'
        }
    };

    if (body) opts.body = JSON.stringify(body);

    const res = await fetch(url, opts);
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Bexio ${res.status}: ${text}`);
    }
    return res.json();
}

async function searchContact(name) {
    const data = await bexioRequest('POST', '/2.0/contact/search', [
        { field: 'name_1', value: name, criteria: 'like' }
    ]);
    return data;
}

async function searchContactByEmail(email) {
    if (!email) return [];
    const data = await bexioRequest('POST', '/2.0/contact/search', [
        { field: 'mail', value: email, criteria: 'like' }
    ]);
    return data;
}

function applyAddressFields(payload, formData) {
    // Bexio v2: "address" est en lecture seule, utiliser street_name + house_number
    if (formData.rue_facturation) {
        const parts = formData.rue_facturation.match(/^(.+?)\s+(\d+\s*\w*)$/);
        if (parts) {
            payload.street_name = parts[1];
            payload.house_number = parts[2];
        } else {
            payload.street_name = formData.rue_facturation;
        }
    }
}

function applySalutation(payload, formData) {
    const salutMap = { 'M.': 1, 'Mme': 2 };  // Bexio: 1=Herr, 2=Frau
    if (salutMap[formData.appellation]) {
        payload.salutation_id = salutMap[formData.appellation];
    }
}

function buildContactPayload(formData) {
    // Contact privé classique (utilise l'adresse de facturation)
    const payload = {
        contact_type_id: 2,  // Bexio: 2=Privat
        name_1: formData.nom_famille,
        name_2: formData.prenom,
        postcode: formData.npa_facturation,
        city: formData.localite_facturation,
        country_id: 1,
        mail: formData.email,
        phone_fixed: formData.telephone || '',
        user_id: BEXIO_IDS.user_id,
        owner_id: BEXIO_IDS.user_id,
        language_id: BEXIO_IDS.language_id
    };
    applyAddressFields(payload, formData);
    applySalutation(payload, formData);
    return payload;
}

function buildCompanyPayload(formData) {
    // Contact entreprise (porte l'adresse de facturation)
    const payload = {
        contact_type_id: 1,  // Bexio: 1=Firma
        name_1: formData.nom_entreprise,
        name_2: '',
        postcode: formData.npa_facturation,
        city: formData.localite_facturation,
        country_id: 1,
        mail: formData.email,
        phone_fixed: formData.telephone || '',
        user_id: BEXIO_IDS.user_id,
        owner_id: BEXIO_IDS.user_id,
        language_id: BEXIO_IDS.language_id
    };
    applyAddressFields(payload, formData);
    return payload;
}

function buildPersonPayload(formData) {
    // Personne de contact liée à l'entreprise (sans adresse propre)
    const payload = {
        contact_type_id: 2,  // Bexio: 2=Privat
        name_1: formData.nom_famille,
        name_2: formData.prenom,
        country_id: 1,
        mail: formData.email,
        phone_fixed: formData.telephone || '',
        user_id: BEXIO_IDS.user_id,
        owner_id: BEXIO_IDS.user_id,
        language_id: BEXIO_IDS.language_id
    };
    applySalutation(payload, formData);
    return payload;
}

async function createContact(formData) {
    return bexioRequest('POST', '/2.0/contact', buildContactPayload(formData));
}

async function updateContact(contactId, formData) {
    return bexioRequest('POST', `/2.0/contact/${contactId}`, buildContactPayload(formData));
}

async function createCompany(formData) {
    return bexioRequest('POST', '/2.0/contact', buildCompanyPayload(formData));
}

async function updateCompany(contactId, formData) {
    return bexioRequest('POST', `/2.0/contact/${contactId}`, buildCompanyPayload(formData));
}

async function createPerson(formData) {
    return bexioRequest('POST', '/2.0/contact', buildPersonPayload(formData));
}

async function updatePerson(contactId, formData) {
    return bexioRequest('POST', `/2.0/contact/${contactId}`, buildPersonPayload(formData));
}

async function ensureContactRelation(companyId, personId) {
    try {
        const relations = await bexioRequest('GET', `/2.0/contact/${companyId}/contact_relation`);
        if (Array.isArray(relations) && relations.some(r => r.contact_sub_id === personId)) {
            return; // Déjà liée
        }
    } catch (e) {
        // GET peut échouer si aucune relation — on tente quand même la création
    }
    await bexioRequest('POST', `/2.0/contact/${companyId}/contact_relation`, {
        contact_sub_id: personId,
        description: 'Personne de contact'
    });
}

async function createBexioQuote(formData, contactId, contactSubId) {
    const type = formData.type_certificat;
    const adresse = formData.rue_batiment || formData.rue_facturation;
    const npa = formData.npa_batiment || formData.npa_facturation;
    const loc = formData.localite_batiment || formData.localite_facturation;
    let displayType;
    if (type === 'CECB Plus Transfert') displayType = 'CECB Plus (transfert)';
    else if (type === 'AMO Energie') displayType = 'Accompagnement AMO Énergie';
    else if (type === 'Mandat Physique Batiment') displayType = 'Physique du bâtiment / MaE (SIA)';
    else displayType = type;
    let title = `${displayType} - ${adresse}, ${npa}, ${loc}`;
    if (title.length > 80) title = title.slice(0, 80).trim();  // Bexio : titre limité à 80 caractères

    const isCecbPlus = type === 'CECB Plus' || type === 'CECB Plus Transfert';
    const isAmo = type === 'AMO Energie';
    let footerKey;
    if (isAmo) footerKey = 'footer_conditions_amo';
    else if (isCecbPlus) footerKey = 'footer_conditions_cecb_plus';
    else footerKey = 'footer_conditions';
    const footerCond = getText(footerKey).replace('{pct_acompte}', TARIFS.pct_acompte);
    const footerSrc = getText('footer_source');
    const footer = footerCond + '<br><br>' + footerSrc;

    let header;
    if (isAmo) {
        const bd = buildingData || {};
        const aRue = formData.rue_batiment || formData.rue_facturation;
        const aNpa = formData.npa_batiment || formData.npa_facturation;
        const aLoc = formData.localite_batiment || formData.localite_facturation;
        header = buildAmoHeader(formData, bd, aRue, aNpa, aLoc);
    } else {
        header = (formData.message || '').trim().replace(/\n/g, '<br>') || '\u00A0';  // Espace insecable pour eviter le template Bexio par defaut
    }

    const payload = {
        contact_id: contactId,
        user_id: BEXIO_IDS.user_id,
        title,
        header,
        mwst_type: BEXIO_IDS.mwst_type,
        currency_id: BEXIO_IDS.currency_id,
        language_id: BEXIO_IDS.language_id,
        footer
    };
    if (contactSubId) payload.contact_sub_id = contactSubId;

    // Mandat physique du b\u00E2timent : positions collectives (Sammelposition) \u2192 cr\u00E9ation multi-appels
    if (type === 'Mandat Physique Batiment') {
        return createBexioOfferPhysbat(payload, formData);
    }

    payload.positions = buildPositions(formData, type);
    return bexioRequest('POST', '/2.0/kb_offer', payload);
}

// Cr\u00E9e une offre \u00AB Mandat physique du b\u00E2timent \u00BB avec des positions collectives (KbPositionSubposition).
// Bexio n'accepte pas les sous-positions en cr\u00E9ation inline : il faut cr\u00E9er l'offre puis, pour chaque
// phase, cr\u00E9er la sous-position et ses lignes enfants (parent_id). Plusieurs appels API s\u00E9quentiels.
async function createBexioOfferPhysbat(payload, formData) {
    const t = getActiveTarifs();
    const taux = t.taux_horaire_physbat;
    const ty = getPhysbatType();
    const maeForfait = getMaeMethode() === 'forfait';
    const sre = computeSre();
    const cf = getDossierComplexFactor();
    const bd = buildingData || {};
    const adresse = formData.rue_batiment || formData.rue_facturation;
    const npa = formData.npa_batiment || formData.npa_facturation;
    const loc = formData.localite_batiment || formData.localite_facturation;

    // En-t\u00EAte objet \u2014 1re position (top-level)
    const buildingLines = [
        `<strong>Mandat de physique du b\u00E2timent (cahier des charges Arphybat, phases SIA)</strong>`,
        `- B\u00E2timent ${PHYSBAT_TYPE_LABEL[ty]} sous l'angle de la physique du b\u00E2timent`,
        `- EGID n\u00B0${bd.egid || '\u2014'}`,
        `- ${adresse}, CH ${npa}, ${loc}`
    ];
    if (bd.lparz) buildingLines.push(`- Parcelle n\u00B0${bd.lparz}`);
    if (bd.gastw) buildingLines.push(`- ${bd.gastw} niveaux hors sol`);
    if (bd.garea) buildingLines.push(`- Surface au sol ${bd.garea} m\u00B2`);
    if (bd.gbauj) buildingLines.push(`- Ann\u00E9e de construction : ${bd.gbauj}`);

    const offer = await bexioRequest('POST', '/2.0/kb_offer', Object.assign({}, payload, {
        positions: [{ type: 'KbPositionText', text: buildingLines.join('<br>') }]
    }));
    const oid = offer.id;
    const ep = '/2.0/kb_offer/' + oid;
    addLog(`Offre #${offer.document_nr || oid} cr\u00E9\u00E9e \u2014 ajout des positions collectives...`, 'info');

    const optionals = [];  // prestations optionnelles \u2192 groupe en fin d'offre

    // Une sous-position (collective) par phase \u2014 TOUJOURS cr\u00E9\u00E9e (toutes les phases apparaissent)
    for (const p of PHYSBAT_PHASES) {
        const isMae = p.code === '33';
        const subTitle = `Phase ${p.code} \u2014 ${p.titre}` + (p.livrable ? ` (Livrable : ${p.livrable})` : '');
        const sub = await bexioRequest('POST', ep + '/kb_position_subposition', { text: subTitle, show_pos_nr: false });
        const subId = sub.id;

        if (isMae && maeForfait) {
            const checked = p.prestations.filter((pr, i) => document.getElementById(`pbpr_${p.key}_${i}`)?.checked);
            if (checked.length) {
                const prix = Math.round((t.dossier_diren_base + t.dossier_diren_coef * sre) * cf);
                const txt = ['Mise \u00E0 l\'enqu\u00EAte \u2014 forfait :'].concat(checked.map(pr => '- ' + pr.t)).join('<br>');
                await bexioRequest('POST', ep + '/kb_position_custom', { amount: '1', unit_price: String(prix), unit_id: BEXIO_IDS.unit_id, tax_id: BEXIO_IDS.tax_id, text: txt, parent_id: subId });
            }
        } else {
            for (let i = 0; i < p.prestations.length; i++) {
                const pr = p.prestations[i];
                const cb = document.getElementById(`pbpr_${p.key}_${i}`);
                if (!cb || !cb.checked) continue;
                const h = parseFloat(document.getElementById(`pbprh_${p.key}_${i}`)?.value) || 0;
                if (h <= 0) continue;
                const opt = document.getElementById(`pbpropt_${p.key}_${i}`)?.checked;
                const child = { amount: String(h), unit_price: String(taux), unit_id: BEXIO_IDS.unit_id_heures, tax_id: BEXIO_IDS.tax_id, text: pr.t };
                if (opt) optionals.push(Object.assign({ phase: p.code }, child));
                else await bexioRequest('POST', ep + '/kb_position_custom', Object.assign({ parent_id: subId }, child));
            }
        }

        // Mesures de subvention (Programme B\u00E2timent) \u2014 rattach\u00E9es \u00E0 la phase 33
        if (isMae) {
            const mes = PB_MESURES.filter(m => document.getElementById(`pb_m_${m.id}`)?.checked);
            for (const m of mes) {
                await bexioRequest('POST', ep + '/kb_position_custom', { amount: '1', unit_price: String(t[m.tarif_key] || 0), unit_id: BEXIO_IDS.unit_id, tax_id: BEXIO_IDS.tax_id, text: getText(m.text_key), parent_id: subId });
            }
        }
    }

    // Textes finaux (top-level)
    await bexioRequest('POST', ep + '/kb_position_text', { text: getText('dossier_vd_non_incluses') });
    await bexioRequest('POST', ep + '/kb_position_text', { text: getText('dossier_vd_responsabilite') });

    // Groupe \u00AB Prestations optionnelles \u00BB en fin d'offre (non compris dans le total)
    if (optionals.length) {
        const sub = await bexioRequest('POST', ep + '/kb_position_subposition', { text: 'Prestations optionnelles (non comprises dans le total)', show_pos_nr: false, is_optional: true });
        for (const c of optionals) {
            await bexioRequest('POST', ep + '/kb_position_custom', { amount: c.amount, unit_price: c.unit_price, unit_id: c.unit_id, tax_id: BEXIO_IDS.tax_id, text: 'Phase ' + c.phase + ' \u2014 ' + c.text, parent_id: sub.id, is_optional: true });
        }
    }

    addLog(`Positions collectives ajout\u00E9es \u00E0 l'offre #${offer.document_nr || oid}`, 'success');
    return offer;
}

function buildPositions(formData, type) {
    const adresse = formData.rue_batiment || formData.rue_facturation;
    const npa = formData.npa_batiment || formData.npa_facturation;
    const loc = formData.localite_batiment || formData.localite_facturation;
    const bd = buildingData || {};
    const positions = [];

    if (type === 'Conseil Incitatif') {
        // Conseil Incitatif position
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(TARIFS.prix_conseil_incitatif),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: `Conseil incitatif Chauffez renouvelable® :<br>- EGID n°${bd.egid || '—'}<br>- ${adresse}, ${npa} ${loc}`
        });
        // Prestations text
        positions.push({
            type: 'KbPositionText',
            text: getText('prestations_incluses_conseil')
        });
        // Message du prospect → va dans le header du devis
        return positions;
    }

    if (type === 'AMO Energie') {
        return buildPositionsAmo(formData, bd, adresse, npa, loc);
    }

    // (Mandat Physique Batiment : traité hors buildPositions, via createBexioOfferPhysbat — positions collectives)

    // Main position
    const pricing = calculatePricing();
    const mainPrice = pricing.lines[0] ? parseInt(pricing.lines[0].value) || 0 : 0;
    const isTransfert = type === 'Transfert CECB';
    const isPlusTransfert = type === 'CECB Plus Transfert';
    const buildingDesc = `- EGID n°${bd.egid || '—'}<br>- ${adresse}, ${npa} ${loc}<br>- ${bd.gastw || 2} niveaux hors sol<br>- Surface au sol ${bd.garea || '?'} m²<br>- Année de construction : ${bd.gbauj || '?'}`;

    // CECB Plus avec transfert
    if (isPlusTransfert) {
        const t = getActiveTarifs();

        // Transfert du CECB (avant la position principale)
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(t.frais_maj_transfert_cecb),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Transfert du CECB'
        });

        // Mise à jour CECB (prix reduit)
        positions.push({
            type: 'KbPositionArticle',
            article_id: 4,  // Mise a jour CECB
            amount: '1',
            unit_price: String(mainPrice),
            tax_id: BEXIO_IDS.tax_id,
            text: `Mise à jour du certificat CECB® :<br>${buildingDesc}`
        });

        // Frais de mise à jour CECB
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(t.frais_maj_cecb),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Frais de mise à jour du CECB sur la plateforme CECB (nouveaux tarifs à partir du 01.01.2026)'
        });

        // CECB Plus (prix basé sur cecbPrice brut)
        const plusLine = pricing.lines.find(l => l.label.includes('Plus'));
        const plusPrice = plusLine ? parseInt(plusLine.value) || 0 : 0;
        positions.push({
            type: 'KbPositionArticle',
            article_id: BEXIO_IDS.article_cecb_plus,
            amount: '1',
            unit_price: String(plusPrice),
            tax_id: BEXIO_IDS.tax_id,
            text: `Etablissement d'un certificat CECB® Plus, en sus :<br>- ${adresse}, ${npa} ${loc}`
        });

        // Frais emission CECB Plus
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(t.frais_emission_cecb_plus),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Frais d\'émission du rapport CECB Plus sur la plateforme (nouveaux tarifs à partir du 01.01.2026)'
        });

        // Subventions info text
        positions.push({
            type: 'KbPositionText',
            text: getText('subventions_cecb_plus')
        });

        // Demande de subvention IM-07
        const subvEl = document.getElementById('inclure_subvention');
        if (subvEl && subvEl.checked) {
            positions.push({
                type: 'KbPositionCustom',
                amount: '1',
                unit_price: String(t.demande_subvention_cecb_plus),
                unit_id: BEXIO_IDS.unit_id,
                tax_id: BEXIO_IDS.tax_id,
                text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- Mesure IM-07: Etablissement d\'un CECB®Plus'
            });
        }

        // Conseil et restitution du rapport CECB Plus
        positions.push({
            type: 'KbPositionCustom',
            amount: '1.5',
            unit_price: String(t.conseil_restitution_cecb_plus),
            unit_id: BEXIO_IDS.unit_id_heures,  // heures ("h")
            tax_id: BEXIO_IDS.tax_id,
            text: 'Conseils à la restitution du rapport CECB®Plus<br>- Lecture commentée du rapport de conseil'
        });

        // Forfait execution
        const forfait = getForfaitExecution(formData.delai || 'Normal');
        if (forfait > 0) {
            positions.push({
                type: 'KbPositionArticle',
                article_id: BEXIO_IDS.article_forfait_execution,
                amount: '1',
                unit_price: String(forfait),
                tax_id: BEXIO_IDS.tax_id,
                text: `Forfait relatif au délai d'exécution :<br>- Normal > 10 jours ouvrés, à convenir : 0.- HT<br>- Express < 5 jours ouvrés : 155.- HT<br>- Urgent < 48h : 310.- HT`
            });
        }

        // Prestations incluses
        positions.push({
            type: 'KbPositionText',
            text: getText('prestations_incluses_cecb_plus')
        });

        // Prestations non-incluses
        const nonIncluses = getText('prestations_non_incluses_cecb_plus');
        if (nonIncluses) {
            positions.push({
                type: 'KbPositionText',
                text: nonIncluses
            });
        }

        // Responsabilite
        positions.push({
            type: 'KbPositionText',
            text: getText('responsabilite_cecb')
        });

        return positions;
    }

    // Transfert du CECB — avant la position principale pour Transfert CECB
    if (isTransfert) {
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(getActiveTarifs().frais_maj_transfert_cecb),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Transfert du CECB'
        });
    }

    positions.push({
        type: 'KbPositionArticle',
        article_id: isTransfert ? 4 : BEXIO_IDS.article_cecb,  // 4 = Mise a jour CECB
        amount: '1',
        unit_price: String(mainPrice),
        tax_id: BEXIO_IDS.tax_id,
        text: isTransfert
            ? `Mise à jour du certificat CECB® :<br>${buildingDesc}`
            : `Etablissement d'un certificat CECB® :<br>${buildingDesc}`
    });

    // Frais emission — pas pour Transfert CECB
    if (!isTransfert) {
        positions.push({
            type: 'KbPositionArticle',
            article_id: BEXIO_IDS.article_frais_emission,
            amount: '1',
            unit_price: String(getActiveTarifs().frais_emission_cecb),
            tax_id: BEXIO_IDS.tax_id,
            text: 'Frais d\'émission du rapport CECB sur la plateforme (nouveaux tarifs à partir du 01.01.2026)'
        });
    }

    // CECB Plus
    if (type === 'CECB Plus') {
        const plusLine = pricing.lines.find(l => l.label.includes('Plus'));
        const plusPrice = plusLine ? parseInt(plusLine.value) || 0 : 0;

        positions.push({
            type: 'KbPositionArticle',
            article_id: BEXIO_IDS.article_cecb_plus,
            amount: '1',
            unit_price: String(plusPrice),
            tax_id: BEXIO_IDS.tax_id,
            text: `Etablissement d'un certificat CECB® Plus, en sus :<br>- ${adresse}, ${npa} ${loc}`
        });

        // Frais emission CECB Plus
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(getActiveTarifs().frais_emission_cecb_plus),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Frais d\'émission du rapport CECB Plus sur la plateforme (nouveaux tarifs à partir du 01.01.2026)'
        });

        // Subventions info text
        positions.push({
            type: 'KbPositionText',
            text: getText('subventions_cecb_plus')
        });

        // Demande de subvention IM-07
        const subvEl = document.getElementById('inclure_subvention');
        if (subvEl && subvEl.checked) {
            positions.push({
                type: 'KbPositionCustom',
                amount: '1',
                unit_price: String(getActiveTarifs().demande_subvention_cecb_plus),
                unit_id: BEXIO_IDS.unit_id,
                tax_id: BEXIO_IDS.tax_id,
                text: 'Demande de subvention par l\'expert CECB selon les conditions d\'éligibilité du Programme des Bâtiments :<br>- Mesure IM-07: Etablissement d\'un CECB®Plus'
            });
        }

        // Conseil et restitution du rapport CECB Plus
        positions.push({
            type: 'KbPositionCustom',
            amount: '1.5',
            unit_price: String(getActiveTarifs().conseil_restitution_cecb_plus),
            unit_id: BEXIO_IDS.unit_id_heures,  // heures ("h")
            tax_id: BEXIO_IDS.tax_id,
            text: 'Conseils à la restitution du rapport CECB®Plus<br>- Lecture commentée du rapport de conseil'
        });
    }

    // Forfait execution
    const forfait = getForfaitExecution(formData.delai || 'Normal');
    if (forfait > 0) {
        const delaiLabel = (formData.delai || 'Normal').split('(')[0].trim();
        positions.push({
            type: 'KbPositionArticle',
            article_id: BEXIO_IDS.article_forfait_execution,
            amount: '1',
            unit_price: String(forfait),
            tax_id: BEXIO_IDS.tax_id,
            text: `Forfait relatif au délai d'exécution :<br>- Normal > 10 jours ouvrés, à convenir : 0.- HT<br>- Express < 5 jours ouvrés : 155.- HT<br>- Urgent < 48h : 310.- HT`
        });
    }

    // Prestations incluses
    const prestationsKey = isTransfert ? 'prestations_incluses_transfert'
        : type === 'CECB Plus' ? 'prestations_incluses_cecb_plus' : 'prestations_incluses_cecb';
    positions.push({
        type: 'KbPositionText',
        text: getText(prestationsKey)
    });

    // Prestations non-incluses
    const nonInclusesKey = isTransfert ? 'prestations_non_incluses_transfert'
        : type === 'CECB Plus' ? 'prestations_non_incluses_cecb_plus' : 'prestations_non_incluses_cecb';
    const nonIncluses = getText(nonInclusesKey);
    if (nonIncluses) {
        positions.push({
            type: 'KbPositionText',
            text: nonIncluses
        });
    }

    // Responsabilite text
    positions.push({
        type: 'KbPositionText',
        text: getText('responsabilite_cecb')
    });

    // Message du prospect → va dans le header du devis (pas en position)

    return positions;
}

// ==========================================
// FORM SUBMISSION
// ==========================================
async function handleSubmit(e) {
    e.preventDefault();

    const submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creation en cours...';

    const form = document.getElementById('devisForm');
    const fd = new FormData(form);
    const data = {};
    fd.forEach((v, k) => { data[k] = v; });

    // Copy addresses if identical
    if (document.getElementById('adresse_identique').checked) {
        data.rue_batiment = data.rue_facturation;
        data.npa_batiment = data.npa_facturation;
        data.localite_batiment = data.localite_facturation;
    }

    // S'assurer que les données RegBL (EGID, parcelle, surface…) sont chargées pour l'objet.
    // Si l'adresse a été saisie sans déclencher la recherche RegBL, on la charge maintenant.
    const bRue = data.rue_batiment, bNpa = data.npa_batiment, bLoc = data.localite_batiment;
    if (bRue && bNpa && bLoc && (!buildingData || !buildingData.egid || buildingData.egid === '—')) {
        addLog('Chargement des données RegBL (EGID) avant création du devis...', 'info');
        try { await fetchBuildingData(bRue, bNpa, bLoc); } catch (e) { addLog('RegBL non disponible: ' + e.message, 'warning'); }
    }

    // Avertir si la distance n'a pas été récupérée (hors Conseil Incitatif et AMO Énergie — pas de frais de déplacement)
    if (data.type_certificat !== 'Conseil Incitatif' && data.type_certificat !== 'AMO Energie' && data.type_certificat !== 'Mandat Physique Batiment' && (distanceFetchFailed || cachedDistanceKm === 0)) {
        if (!confirm('La distance n\'a pas pu être calculée. Le prix ne comprend pas les frais de déplacement.\n\nCréer le devis quand même ?')) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Creer le devis dans Bexio';
            return;
        }
    }

    addLog(`Creation: ${data.type_certificat} pour ${data.prenom} ${data.nom_famille}`, 'info');

    try {
        // 1. Search or create contact
        let contactId;
        let contactSubId = null;

        if (data.type_contact === 'Societe') {
            // 1a. Entreprise (porte l'adresse)
            addLog(`Recherche de l'entreprise "${data.nom_entreprise}" dans Bexio...`, 'info');
            const companies = await searchContact(data.nom_entreprise);
            if (companies.length > 0) {
                contactId = companies[0].id;
                addLog(`Entreprise existante: ID ${contactId} — mise a jour...`, 'info');
                await updateCompany(contactId, data);
                addLog(`Entreprise mise a jour: ID ${contactId}`, 'success');
            } else {
                addLog('Creation de l\'entreprise...', 'info');
                const newCompany = await createCompany(data);
                contactId = newCompany.id;
                addLog(`Entreprise creee: ID ${contactId}`, 'success');
            }

            // 1b. Personne de contact liée — uniquement si demandée (case « Ajouter une personne de contact »)
            if (data.ajouter_personne && data.nom_famille) {
                addLog(`Recherche de la personne de contact ${data.prenom} ${data.nom_famille}...`, 'info');
                let persons = data.email ? await searchContactByEmail(data.email) : [];
                if (persons.length === 0) {
                    persons = await searchContact(data.nom_famille);
                    // Filtrer aux contact_type_id = 2 (Privat) avec prenom correspondant
                    persons = persons.filter(p => p.contact_type_id === 2 && (p.name_2 || '').toLowerCase() === (data.prenom || '').toLowerCase());
                }
                if (persons.length > 0) {
                    contactSubId = persons[0].id;
                    addLog(`Personne existante: ID ${contactSubId} — mise a jour...`, 'info');
                    await updatePerson(contactSubId, data);
                    addLog(`Personne mise a jour: ID ${contactSubId}`, 'success');
                } else {
                    addLog('Creation de la personne de contact...', 'info');
                    const newPerson = await createPerson(data);
                    contactSubId = newPerson.id;
                    addLog(`Personne creee: ID ${contactSubId}`, 'success');
                }

                // 1c. Lier la personne à l'entreprise
                try {
                    await ensureContactRelation(contactId, contactSubId);
                    addLog(`Personne liee a l'entreprise`, 'success');
                } catch (e) {
                    addLog(`Avertissement: lien entreprise-personne non cree (${e.message})`, 'info');
                }
            } else {
                addLog('Offre entreprise sans personne de contact', 'info');
            }
        } else {
            addLog('Recherche du contact dans Bexio...', 'info');
            const contacts = await searchContact(data.nom_famille);
            if (contacts.length > 0) {
                contactId = contacts[0].id;
                addLog(`Contact existant trouve: ID ${contactId} — mise a jour...`, 'info');
                await updateContact(contactId, data);
                addLog(`Contact mis a jour: ID ${contactId}`, 'success');
            } else {
                addLog('Creation du contact...', 'info');
                const newContact = await createContact(data);
                contactId = newContact.id;
                addLog(`Contact cree: ID ${contactId}`, 'success');
            }
        }

        // 2. Create quote
        addLog('Creation de l\'offre Bexio...', 'info');
        const quote = await createBexioQuote(data, contactId, contactSubId);
        addLog(`Offre creee: #${quote.document_nr} (ID: ${quote.id})`, 'success');

        // 3. Save to history
        const pricing = calculatePricing();
        const session = typeof getSession === 'function' ? getSession() : null;
        saveSubmission({
            date: new Date().toISOString(),
            type: data.type_certificat,
            client: data.type_contact === 'Prive' ? (data.prenom + ' ' + data.nom_famille) : data.nom_entreprise,
            address: (data.rue_batiment || data.rue_facturation) + ', ' + (data.npa_batiment || data.npa_facturation) + ' ' + (data.localite_batiment || data.localite_facturation),
            total: pricing.total,
            quoteNr: quote.document_nr || '',
            quoteId: quote.id || '',
            contactId: contactId,
            user: session ? session.email : '',
            formData: data
        });
        addLog('Soumission enregistree dans l\'historique', 'success');

        // 4. Clear temp tarifs after successful submission
        if (tempTarifs) {
            tempTarifs = null;
            loadTarifs();
            renderTarifGrid();
            updatePricePreview();
            addLog('Tarifs temporaires expires (retour aux tarifs permanents)', 'info');
        }

        // Open Bexio quote page in browser
        if (quote.id) {
            const bexioUrl = `https://office.bexio.com/index.php/kb_offer/show/id/${quote.id}`;
            window.open(bexioUrl, '_blank');
            addLog(`Ouverture de l'offre dans Bexio: ${bexioUrl}`, 'info');
        }

        // Show success
        submitBtn.textContent = 'Devis cree !';
        setTimeout(() => {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Creer le devis';
        }, 3000);

    } catch (err) {
        addLog(`Erreur: ${err.message}`, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Creer le devis';
    }
}

// ==========================================
// AMO ÉNERGIE — rendu UI & build positions
// ==========================================
function renderAmoTravaux() {
    const el = document.getElementById('amoTravaux');
    if (!el) return;
    let html = '';
    AMO_CATEGORIES.forEach(cat => {
        html += `<div class="amo-travaux-category"><div class="amo-travaux-cat-title">${escapeHtml(cat.name)}</div>`;
        cat.items.forEach(item => {
            const texts = AMO_TEXT_SHORT_LABELS[item.id] || [];
            const options = texts.map((lbl, i) => `<option value="${i}">${escapeHtml(lbl)}</option>`).join('');
            html += `
                <div class="amo-travaux-item">
                    <label class="amo-travaux-row">
                        <input type="checkbox" id="amo_item_${item.id}" data-item-id="${item.id}">
                        <span class="amo-travaux-item-label">${escapeHtml(item.label)}</span>
                    </label>
                    <select id="amo_text_${item.id}" class="amo-travaux-select" data-item-id="${item.id}">${options}</select>
                </div>`;
        });
        html += '</div>';
    });
    el.innerHTML = html;
}

function renderAmoPhases() {
    const el = document.getElementById('amoPhases');
    if (!el) return;
    el.innerHTML = AMO_PHASES.map(p => {
        const livrableHtml = p.livrable ? `<div class="livrable">Livrable : ${escapeHtml(p.livrable)}</div>` : '';
        const bullets = p.prestations.map(pr => `<li>${escapeHtml(pr)}</li>`).join('');
        const checked = p.default ? 'checked' : '';
        return `
            <div class="amo-phase-item" data-phase-id="${p.id}">
                <div class="amo-phase-header">
                    <input type="checkbox" id="amo_phase_${p.key}" ${checked}>
                    <span class="amo-phase-title">Phase ${p.id} — ${escapeHtml(p.titre)}</span>
                    <label class="amo-phase-opt" title="Inclure comme position optionnelle (non comptée dans le total)">
                        <input type="checkbox" id="amo_phase_opt_${p.key}">
                        <span>Optionnelle</span>
                    </label>
                    <span class="amo-phase-toggle">▶</span>
                </div>
                <div class="amo-phase-body">
                    ${livrableHtml}
                    <ul>${bullets}</ul>
                </div>
            </div>`;
    }).join('');

    // Toggle open/close on header click (except on checkbox/label)
    el.querySelectorAll('.amo-phase-header').forEach(h => {
        h.addEventListener('click', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.closest('.amo-phase-opt')) return;
            h.parentElement.classList.toggle('open');
        });
    });
}

function renderAmoSubventions() {
    const el = document.getElementById('amoSubventions');
    if (!el) return;
    el.innerHTML = AMO_SUBVENTIONS.map(s => {
        const checked = s.default ? 'checked' : '';
        return `<label><input type="checkbox" id="amo_subv_${s.id}" data-subv-id="${s.id}" ${checked}><span>${escapeHtml(s.label)}</span></label>`;
    }).join('');
}

function initAmoUi() {
    renderAmoTravaux();
    renderAmoPhases();
    renderAmoSubventions();
    renderPbMesures();
    renderPhysbatPhases();
}

// Retourne les travaux cochés groupés par catégorie avec leur texte long sélectionné
function getCheckedTravauxByCategory() {
    const out = {};
    AMO_CATEGORIES.forEach(cat => {
        const items = [];
        cat.items.forEach(item => {
            const cb = document.getElementById(`amo_item_${item.id}`);
            if (cb && cb.checked) {
                const sel = document.getElementById(`amo_text_${item.id}`);
                const idx = sel ? parseInt(sel.value) || 0 : 0;
                const text = (AMO_TEXT_LIBRARY[item.id] || [])[idx] || item.label;
                items.push({ id: item.id, itemLabel: item.label, text });
            }
        });
        if (items.length) out[cat.name] = items;
    });
    return out;
}

function formatAmoVariante(formData) {
    const num = formData.amo_variante_num || '2';
    const nom = (formData.amo_variante_nom || '').trim();
    return nom ? `Variante ${num} : ${nom}` : `Variante ${num}`;
}

function buildAmoHeader(formData, bd, adresse, npa, loc) {
    const variante = formatAmoVariante(formData);
    const dateCecbPlus = formData.amo_date_cecb_plus
        ? new Date(formData.amo_date_cecb_plus).toLocaleDateString('fr-CH')
        : '—';
    const montantB = parseFloat(formData.amo_montant_b) || 0;
    const typeReno = formData.amo_type_renovation || 'partielle';
    const typeRenoLabel = { partielle: 'rénovation partielle', globale: 'rénovation globale', neuf: 'neuf / transformation lourde' }[typeReno] || typeReno;

    let header = `Offre d'accompagnement AMO Énergie selon ${escapeHtml(variante)} du CECB Plus du ${dateCecbPlus} :<br>`;
    header += `- Montant (B) déterminant les travaux ${montantB.toLocaleString('fr-CH')}.- : ${escapeHtml(typeRenoLabel)}<br>`;

    const byCat = getCheckedTravauxByCategory();
    Object.entries(byCat).forEach(([catName, items]) => {
        header += `<br>${escapeHtml(catName)} :<br>`;
        header += items.map(x => `- ${x.text}`).join('<br>') + '<br>';
    });

    // Message prospect prepended (optionnel)
    const msg = (formData.message || '').trim();
    if (msg) {
        header = msg.replace(/\n/g, '<br>') + '<br><br>' + header;
    }
    return header;
}

function buildPositionsAmo(formData, bd, adresse, npa, loc) {
    const t = getActiveTarifs();
    const positions = [];
    const montantB = parseFloat(formData.amo_montant_b) || 0;
    const br = computeAmoRate();

    // Phases cochées + subventions cochées
    const phasesChecked = AMO_PHASES.filter(p => document.getElementById(`amo_phase_${p.key}`)?.checked);
    const subvChecked = AMO_SUBVENTIONS.filter(s => document.getElementById(`amo_subv_${s.id}`)?.checked);

    // Bâtiment (repris dans la 1re phase pour situer l'objet)
    const buildingLines = [
        `- EGID n°${bd.egid || '—'}`,
        `- ${adresse}, CH ${npa}, ${loc}`
    ];
    if (bd.gwr) buildingLines.push(`- GWR : Gebäudestatus n°${bd.gwr}`);
    if (bd.lparz) buildingLines.push(`- Parcelle n°${bd.lparz}`);
    if (bd.gastw) buildingLines.push(`- ${bd.gastw} niveaux hors sol`);
    if (bd.garea) buildingLines.push(`- Surface au sol ${bd.garea} m²`);
    if (bd.gbauj) buildingLines.push(`- Année de construction : ${bd.gbauj}`);

    const mentionSia = getText('amo_mention_sia');
    const titreAmo = getText('amo_entete_titre');

    // Récap en tête des positions (travaux + Montant B) — visible au-dessus des phases
    const variante = formatAmoVariante(formData);
    const dateCecbPlus = formData.amo_date_cecb_plus
        ? new Date(formData.amo_date_cecb_plus).toLocaleDateString('fr-CH')
        : '—';
    const typeReno = formData.amo_type_renovation || 'partielle';
    const typeRenoLabel = { partielle: 'rénovation partielle', globale: 'rénovation globale', neuf: 'neuf / transformation lourde' }[typeReno] || typeReno;

    const recapLines = [
        `<strong>Offre d'accompagnement AMO Énergie selon ${variante} du CECB Plus du ${dateCecbPlus}</strong>`,
        `- Montant (B) déterminant les travaux : ${montantB.toLocaleString('fr-CH')}.- HT — ${typeRenoLabel}`
    ];
    const byCat = getCheckedTravauxByCategory();
    Object.entries(byCat).forEach(([catName, items]) => {
        recapLines.push('');
        recapLines.push(`<strong>${catName} :</strong>`);
        items.forEach(x => recapLines.push(`- ${x.text}`));
    });
    positions.push({ type: 'KbPositionText', text: recapLines.join('<br>') });

    // Une position billable par phase
    phasesChecked.forEach((p, idx) => {
        const weight = t[`amo_poids_phase_${p.id}`] || 0;
        const pctPhase = br.baseRate * weight / 100 * br.regCoef;
        const phaseAmount = Math.round(montantB * pctPhase / 100);
        const optEl = document.getElementById(`amo_phase_opt_${p.key}`);
        const isOptional = optEl && optEl.checked;

        const lines = [`<strong>Phase ${p.id} — ${p.titre}</strong>`];
        if (p.livrable) lines.push(`<em>Livrable : ${p.livrable}</em>`);
        p.prestations.forEach(pr => lines.push(`- ${pr}`));
        // Phase 7 : lister les subventions cochées
        if (p.id === 7 && subvChecked.length > 0) {
            lines.push('- Démarches réalisées pour les subventions suivantes :');
            subvChecked.forEach(s => lines.push(`  • ${s.label}`));
        }
        // 1re phase : contexte SIA + bâtiment (sans mention interne du taux)
        if (idx === 0) {
            lines.push('');
            lines.push(`- ${mentionSia}`);
            buildingLines.forEach(bl => lines.push(bl));
        }

        const position = {
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(phaseAmount),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: lines.join('<br>')
        };
        if (isOptional) position.is_optional = true;
        positions.push(position);
    });

    // Mention dépassement
    const depassement = getText('amo_mention_depassement').replace('{taux_horaire_depassement_amo}', t.taux_horaire_depassement_amo);
    positions.push({ type: 'KbPositionText', text: depassement });

    // Données à fournir
    positions.push({ type: 'KbPositionText', text: getText('donnees_a_fournir_amo') });

    // Demandes de subventions — listées dans la phase 7 (pas de position billable séparée, option B)

    // MAJ CECB après travaux
    const majEl = document.getElementById('amo_maj_cecb');
    if (majEl && majEl.checked) {
        positions.push({ type: 'KbPositionText', text: '<strong>Mise à jour du rapport CECB après travaux</strong>' });
        positions.push({
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(t.frais_maj_cecb),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: 'Frais de mise à jour du rapport CECB sur la plateforme'
        });
        const rabais = parseFloat(document.getElementById('amo_maj_cecb_rabais')?.value) || 0;
        const prixMajBrut = t.maj_cecb_post_travaux;
        const position = {
            type: 'KbPositionCustom',
            amount: '1',
            unit_price: String(prixMajBrut),
            unit_id: BEXIO_IDS.unit_id,
            tax_id: BEXIO_IDS.tax_id,
            text: `Mise à jour du rapport CECB :<br>- ${adresse}, CH ${npa}, ${loc}`
        };
        if (rabais > 0) {
            position.discount_in_percent = String(rabais);
        }
        positions.push(position);
        // Clause responsabilité CECB (seulement si MAJ CECB incluse)
        positions.push({ type: 'KbPositionText', text: getText('amo_responsabilite_cecb_plus') });
    }

    // Prestations non-incluses AMO
    positions.push({ type: 'KbPositionText', text: getText('prestations_non_incluses_amo') });

    // Clause responsabilité AMO
    positions.push({ type: 'KbPositionText', text: getText('responsabilite_amo') });

    return positions;
}

function renderPbMesures() {
    const el = document.getElementById('pbMesures');
    if (!el) return;
    el.innerHTML = PB_MESURES.map(m => {
        return `<label><input type="checkbox" id="pb_m_${m.id}" data-pb-id="${m.id}"><span><strong>${escapeHtml(m.code)}</strong> — ${escapeHtml(m.label)}</span></label>`;
    }).join('');
}

function getPhysbatType() {
    const sel = document.getElementById('physbat_type');
    return sel ? (parseInt(sel.value) || 2) : 2;
}

// Méthode de calcul de la mise à l'enquête (phase 33) : 'heures' (h × taux) ou 'forfait' (base + coef × SRE × complexité).
function getMaeMethode() {
    const sel = document.getElementById('physbat_mae_methode');
    return sel ? sel.value : 'heures';
}

function renderPhysbatPhases() {
    const el = document.getElementById('physbatPhases');
    if (!el) return;
    const ty = getPhysbatType();
    el.innerHTML = PHYSBAT_PHASES.map(p => {
        const livrableHtml = p.livrable ? `<span class="physbat-livrable">Livrable : ${escapeHtml(p.livrable)}</span>` : '';
        const rows = p.prestations.map((pr, i) => {
            const checked = pr.ty.includes(ty) ? 'checked' : '';
            const isMae = p.code === '33';
            const tip = `Phase ${p.code} — ${p.titre}` + (p.livrable ? ` · Livrable : ${p.livrable}` : '') + `\n\n${pr.t}`;
            return `
                <div class="physbat-presta" title="${escapeHtml(tip)}">
                    <input type="checkbox" id="pbpr_${p.key}_${i}" ${checked}>
                    <label for="pbpr_${p.key}_${i}" class="physbat-presta-label" title="${escapeHtml(tip)}">${escapeHtml(pr.t)}</label>
                    <input type="number" id="pbprh_${p.key}_${i}" value="${pr.h}" min="0" step="0.5" class="physbat-h" title="Heures"${isMae ? ' data-mae="1"' : ''}>
                    <span class="physbat-h-unit">h</span>
                    <label class="physbat-opt-lbl" title="Position optionnelle (non comptée dans le total)">
                        <input type="checkbox" id="pbpropt_${p.key}_${i}"> opt.
                    </label>
                </div>`;
        }).join('');
        return `
            <div class="physbat-phase">
                <div class="physbat-phase-title">Phase ${p.code} — ${escapeHtml(p.titre)} ${livrableHtml}</div>
                <div class="physbat-presta-list">${rows}</div>
            </div>`;
    }).join('');

    // Écouteurs de prix sur tous les champs prestation
    PHYSBAT_PHASES.forEach(p => {
        p.prestations.forEach((pr, i) => {
            ['pbpr', 'pbprh', 'pbpropt'].forEach(prefix => {
                const elx = document.getElementById(`${prefix}_${p.key}_${i}`);
                if (elx) elx.addEventListener(prefix === 'pbprh' ? 'input' : 'change', updatePricePreview);
            });
        });
    });
}

// ==========================================
// FORM INTERACTIONS
// ==========================================
// Société sans personne de contact : masque/dé-requiert les champs personne.
function updatePersonneContactRequired() {
    const isSoc = document.getElementById('type_contact').value === 'Societe';
    const wantPerson = document.getElementById('ajouter_personne')?.checked;
    const skip = isSoc && !wantPerson;  // société sans personne de contact
    const fields = document.getElementById('personneContactFields');
    if (fields) fields.style.display = skip ? 'none' : '';
    ['nom_famille', 'prenom', 'email'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.required = !skip;
    });
}

function setupFormListeners() {
    // Type contact toggle
    document.getElementById('type_contact').addEventListener('change', function () {
        const grp = document.getElementById('group_nom_entreprise');
        const inp = document.getElementById('nom_entreprise');
        const persGrp = document.getElementById('group_ajouter_personne');
        const isSoc = this.value === 'Societe';
        if (isSoc) {
            grp.classList.remove('hidden');
            inp.required = true;
        } else {
            grp.classList.add('hidden');
            inp.required = false;
        }
        // La case « Ajouter une personne de contact » n'est proposée que pour une société
        if (persGrp) persGrp.classList.toggle('hidden', !isSoc);
        updatePersonneContactRequired();
    });

    // Société : possibilité de ne PAS saisir de personne de contact
    const ajouterPersonne = document.getElementById('ajouter_personne');
    if (ajouterPersonne) ajouterPersonne.addEventListener('change', updatePersonneContactRequired);

    // Address identical checkbox
    document.getElementById('adresse_identique').addEventListener('change', function () {
        const fields = document.getElementById('adresse_batiment_fields');
        if (this.checked) {
            fields.classList.add('hidden');
            ['rue_batiment', 'npa_batiment', 'localite_batiment'].forEach(id => {
                document.getElementById(id).required = false;
            });
            // Copy values
            document.getElementById('rue_batiment').value = document.getElementById('rue_facturation').value;
            document.getElementById('npa_batiment').value = document.getElementById('npa_facturation').value;
            document.getElementById('localite_batiment').value = document.getElementById('localite_facturation').value;

            const rue = document.getElementById('rue_batiment').value;
            const npa = document.getElementById('npa_batiment').value;
            const loc = document.getElementById('localite_batiment').value;
            if (rue && npa && loc) fetchBuildingData(rue, npa, loc);
        } else {
            fields.classList.remove('hidden');
            ['rue_batiment', 'npa_batiment', 'localite_batiment'].forEach(id => {
                document.getElementById(id).required = true;
            });
        }
    });

    // Certificate type → toggle delai + rabais + subvention + AMO
    document.getElementById('type_certificat').addEventListener('change', function () {
        const delaiGrp = document.getElementById('group_delai');
        const rabaisGrp = document.getElementById('rabaisGroup');
        const subvGrp = document.getElementById('subventionGroup');
        const amoSec = document.getElementById('amoSection');
        const physbatSec = document.getElementById('physbatSection');
        const isAmo = this.value === 'AMO Energie';
        const isPhysbat = this.value === 'Mandat Physique Batiment';

        if (this.value === 'Conseil Incitatif' || isAmo || isPhysbat) {
            delaiGrp.classList.add('hidden');
        } else {
            delaiGrp.classList.remove('hidden');
        }
        if (physbatSec) physbatSec.style.display = isPhysbat ? '' : 'none';
        if (rabaisGrp) {
            rabaisGrp.style.display = (this.value === 'Transfert CECB' || this.value === 'CECB Plus Transfert') ? '' : 'none';
        }
        if (subvGrp) {
            subvGrp.style.display = (this.value === 'CECB Plus' || this.value === 'CECB Plus Transfert') ? '' : 'none';
        }
        if (amoSec) {
            amoSec.style.display = isAmo ? '' : 'none';
            // Masquer les champs CECB non pertinents pour AMO
            const cecbFields = ['nombre_etages', 'sous_sol', 'combles', 'contexte'];
            cecbFields.forEach(id => {
                const field = document.getElementById(id);
                if (field && field.closest('.form-group')) {
                    field.closest('.form-group').style.display = isAmo ? 'none' : '';
                    field.required = isAmo ? false : field.required;
                }
            });
            // Montant B requis pour AMO
            const montantB = document.getElementById('amo_montant_b');
            if (montantB) montantB.required = isAmo;
        }
        updatePricePreview();
    });

    // AMO — inputs qui influent sur le prix
    ['amo_montant_b', 'amo_taux_pct', 'amo_maj_cecb_rabais'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', updatePricePreview);
    });
    // AMO — checkbox MAJ CECB toggle group + price
    const majCecb = document.getElementById('amo_maj_cecb');
    if (majCecb) {
        majCecb.addEventListener('change', function () {
            const grp = document.getElementById('amoMajCecbGroup');
            if (grp) grp.style.display = this.checked ? '' : 'none';
            updatePricePreview();
        });
    }
    // AMO — subventions checkboxes → price
    AMO_SUBVENTIONS.forEach(s => {
        const el = document.getElementById(`amo_subv_${s.id}`);
        if (el) el.addEventListener('change', updatePricePreview);
    });
    // AMO — phases cochées → recalcul taux effectif
    AMO_PHASES.forEach(p => {
        const el = document.getElementById(`amo_phase_${p.key}`);
        if (el) el.addEventListener('change', updatePricePreview);
        const optEl = document.getElementById(`amo_phase_opt_${p.key}`);
        if (optEl) optEl.addEventListener('change', updatePricePreview);
    });
    // AMO — auto-suggest subventions basé sur le texte du travail sélectionné
    const travauxContainer = document.getElementById('amoTravaux');
    if (travauxContainer) {
        const autoSuggest = (itemId) => {
            const cb = document.getElementById(`amo_item_${itemId}`);
            const sel = document.getElementById(`amo_text_${itemId}`);
            if (!cb || !cb.checked || !sel) return;
            const idx = parseInt(sel.value) || 0;
            const text = (AMO_TEXT_LIBRARY[itemId] || [])[idx] || '';
            const subvId = amoDetectSubvFromText(text);
            if (!subvId) return;
            const subvEl = document.getElementById(`amo_subv_${subvId}`);
            if (subvEl && !subvEl.checked) {
                subvEl.checked = true;
                updatePricePreview();
            }
        };
        travauxContainer.addEventListener('change', function (e) {
            const itemId = e.target.dataset.itemId;
            if (!itemId) return;
            autoSuggest(itemId);
            updatePricePreview();
        });
    }

    // Rabais input → update price
    const rabaisInput = document.getElementById('rabais_transfert');
    if (rabaisInput) {
        rabaisInput.addEventListener('input', updatePricePreview);
    }

    // Subvention checkbox → update price
    const subvInput = document.getElementById('inclure_subvention');
    if (subvInput) {
        subvInput.addEventListener('change', updatePricePreview);
    }

    // Mandat physbat — mesures Programme Bâtiment (subvention, rattachées à la phase 33) → update price
    PB_MESURES.forEach(m => {
        const el = document.getElementById(`pb_m_${m.id}`);
        if (el) el.addEventListener('change', updatePricePreview);
    });
    // Mandat physbat — SRE saisie manuellement (utilisée par la méthode forfait) → update price
    const dossierSre = document.getElementById('dossier_sre');
    if (dossierSre) dossierSre.addEventListener('input', updatePricePreview);
    // Mandat physbat — complexité du bâtiment (méthode forfait) → update price
    const dossierComplex = document.getElementById('dossier_complexite');
    if (dossierComplex) dossierComplex.addEventListener('change', updatePricePreview);
    // Mandat physbat — méthode de calcul de la mise à l'enquête (phase 33) → toggle SRE/complexité + prix
    const maeMethode = document.getElementById('physbat_mae_methode');
    if (maeMethode) maeMethode.addEventListener('change', function () {
        const grp = document.getElementById('maeForfaitGroup');
        if (grp) grp.style.display = this.value === 'forfait' ? '' : 'none';
        updatePricePreview();
    });
    // Mandat physbat — type de bâtiment → re-render des phases (heures/défauts) + prix
    const physbatType = document.getElementById('physbat_type');
    if (physbatType) physbatType.addEventListener('change', function () {
        renderPhysbatPhases();
        updatePricePreview();
    });

    // Price-affecting fields
    ['nombre_etages', 'sous_sol', 'combles', 'delai', 'type_certificat'].forEach(id => {
        document.getElementById(id).addEventListener('change', updatePricePreview);
    });
    document.getElementById('nombre_etages').addEventListener('input', updatePricePreview);

    // Form submit
    document.getElementById('devisForm').addEventListener('submit', handleSubmit);
}

function resetForm() {
    document.getElementById('devisForm').reset();
    buildingData = null;
    cachedDistanceKm = 0;
    distanceFetchFailed = false;
    document.getElementById('buildingData').innerHTML = '<div class="price-placeholder">En attente de l\'adresse du batiment...</div>';
    document.getElementById('pricePreview').innerHTML = '<div class="price-placeholder">Remplissez le formulaire pour voir l\'apercu...</div>';
    document.getElementById('adresse_batiment_fields').classList.remove('hidden');
    document.getElementById('group_nom_entreprise').classList.add('hidden');
    document.getElementById('group_delai').classList.remove('hidden');
    // Reset AMO UI
    const amoSec = document.getElementById('amoSection');
    if (amoSec) amoSec.style.display = 'none';
    const physbatSec = document.getElementById('physbatSection');
    if (physbatSec) physbatSec.style.display = 'none';
    const majGrp = document.getElementById('amoMajCecbGroup');
    if (majGrp) majGrp.style.display = 'none';
    initAmoUi();
    addLog('Formulaire reinitialise', 'info');
}

// ==========================================
// URL PREFILL
// ==========================================
function prefillFromURL() {
    const params = new URLSearchParams(window.location.search);
    let count = 0;
    params.forEach((val, key) => {
        const field = document.getElementById(key);
        if (field) {
            field.value = decodeURIComponent(val);
            if (field.tagName === 'SELECT') field.dispatchEvent(new Event('change'));
            count++;
        }
    });
    if (count > 0) addLog(`${count} champ(s) pre-rempli(s) depuis l'URL`, 'success');
}

// ==========================================
// INIT
// ==========================================
window.addEventListener('DOMContentLoaded', () => {
    loadTarifs();
    renderTarifGrid();
    renderTarifHistory();
    renderDraftsList();
    initAmoUi();
    setupAutocomplete('rue_facturation', 'sugFacturation', 'facturation');
    setupAutocomplete('rue_batiment', 'sugBatiment', 'batiment');
    setupFormListeners();
    prefillFromURL();
    updatePricePreview();

    // Navigation
    document.querySelectorAll('.main-nav a[data-view]').forEach(a => {
        a.addEventListener('click', e => {
            e.preventDefault();
            switchView(a.dataset.view);
        });
    });

    // Health check — verifier que le serveur proxy est actif
    fetch('/api/health').then(r => r.json()).then(d => {
        if (d.status === 'ok') {
            addLog('Serveur proxy connecte' + (d.bexio_token ? ' (token Bexio OK)' : ' (ATTENTION: token Bexio manquant)'), d.bexio_token ? 'success' : 'error');
        }
    }).catch(() => {
        addLog('ERREUR: Le serveur local ne repond pas. Verifiez que server.py est lance.', 'error');
    });

    addLog('Application initialisee', 'success');
});
