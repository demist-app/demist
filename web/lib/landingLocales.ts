// The home page in other languages: /fr, /es and so on.
//
// WHY (2026-12-15). About 7 in 10 recorders are outside the main
// English-speaking countries, and no page existed for a search in their
// language. Shorter than the English page on purpose, so it can be kept true.
//
// Every line is a claim about the product. Facts behind them, recheck when
// they change: definitions and notes follow the lecture's language in the
// BROWSER version only (lib/otherLanguages.ts); the Windows app hears English
// only; menus are in English; limits and prices as in lib/faq.ts.
// {m} and {y} are the Pro prices from lib/pricing.ts.
//
// Written without a native speaker checking them. House rules apply in every
// language: no "AI" (IA, KI, SI, YZ...), no em or en dashes.

export interface LandingCopy {
  og: string            // Open Graph locale
  title: string
  description: string
  signIn: string
  languageLabel: string
  h1: [string, string]  // the first part is in the accent colour
  sub: string
  cta: string
  ctaNote: string
  demo: { subject: string; before: string; term: string; after: string; label: string; definition: string }
  stepsTitle: string
  steps: [string, string][]
  featuresTitle: string
  features: [string, string][]
  faqTitle: string
  faq: [string, string][]
  finalTitle: string
  footer: { about: string; support: string; privacy: string }
}

export const LANDING: Record<string, LandingCopy> = {
  fr: {
    og: 'fr_FR',
    title: 'Demist : transcription de cours en direct, avec les mots difficiles expliqués',
    description: 'Demist transcrit tes cours magistraux en direct, explique les termes difficiles en français et crée tes notes, ton glossaire et tes fiches de révision. Gratuit, dans le navigateur.',
    signIn: 'Se connecter', languageLabel: 'Langue',
    h1: ['Ne sois plus jamais', 'perdu en cours.'],
    sub: 'Enregistre ton cours : Demist l’écrit en direct, explique les termes difficiles au moment où ils sont prononcés, puis prépare tes notes, ton glossaire et tes fiches. Tout est dans la langue du cours.',
    cta: 'Commencer gratuitement', ctaNote: 'Dans ton navigateur, sans installation ni carte bancaire.',
    demo: { subject: 'Microéconomie', before: '...donc l’', term: 'élasticité de la demande', after: ' désigne ici...', label: 'Vient d’être dit', definition: 'Mesure à quel point la demande change quand le prix ou le revenu varie.' },
    stepsTitle: 'Comment ça marche',
    steps: [
      ['Lance l’enregistrement', 'Ouvre Demist dans ton navigateur au début du cours et appuie sur le bouton. La langue est reconnue automatiquement.'],
      ['Suis sans décrocher', 'Le texte s’affiche en direct et les termes techniques sont expliqués en une phrase simple, dans la langue du cours.'],
      ['Révise ce qui compte', 'Après le cours, tu retrouves tes notes, ton glossaire et des fiches qui reviennent au bon moment.'],
    ],
    featuresTitle: 'Tout ce qu’il te faut pour suivre et réviser',
    features: [
      ['Notes de cours complètes', 'Des titres et des points clairs à réviser, avec les échéances et les conseils d’examen repris dans les mots de l’enseignant.'],
      ['Glossaire automatique', 'Chaque terme expliqué est enregistré avec sa définition, sans rien avoir à noter.'],
      ['Fiches de révision', 'Les termes deviennent des fiches, présentées juste avant que tu ne les oublies.'],
      ['Un bouton quand tu es perdu', 'Un clic marque le passage, et tu y reviens après le cours.'],
      ['Cours en ligne', 'Fonctionne aussi avec Zoom, Teams ou Panopto ouverts dans un onglet de Chrome ou d’Edge.'],
      ['Lecture confortable', 'Polices Atkinson Hyperlegible et Lexend, espacement, teintes et lecture à voix haute.'],
    ],
    faqTitle: 'Questions fréquentes',
    faq: [
      ['Est-ce que Demist est gratuit ?', 'L’essentiel, oui : les explications en direct, le glossaire, les fiches et les notes de 3 cours par mois. Les 7 premiers jours, tu as Demist Pro sans carte bancaire, avec jusqu’à 5 heures d’enregistrement dans le navigateur. Ensuite, un compte gratuit permet 3 enregistrements dans le navigateur. Sans abonnement, chaque enregistrement dans le navigateur dure 10 minutes au maximum. Demist Pro lève cette limite et rédige les notes de chaque cours, pour {m} par mois ou {y} par an.'],
      ['Quelles langues sont reconnues ?', 'Le français, l’anglais, l’espagnol, l’italien, l’allemand et des dizaines d’autres. Demist reconnaît la langue du cours et écrit les explications et les notes dans cette langue.'],
      ['Faut-il installer quelque chose ?', 'Non, tout fonctionne dans le navigateur. Il existe aussi une application Windows gratuite, mais pour l’instant elle ne comprend que les cours en anglais.'],
      ['Les menus sont-ils en français ?', 'Pas encore. Les menus de l’application sont en anglais, mais la transcription, les explications et les notes sont dans la langue de ton cours.'],
      ['Que devient l’enregistrement ?', 'Dans le navigateur, le son est envoyé à notre serveur pour être transcrit, puis il n’est pas conservé. Demande l’accord de ton enseignant et vérifie les règles de ton université avant d’enregistrer.'],
    ],
    finalTitle: 'Arrive au prochain cours avec une longueur d’avance.',
    footer: { about: 'À propos', support: 'Aide', privacy: 'Confidentialité' },
  },
  es: {
    og: 'es_ES',
    title: 'Demist: transcribe tus clases en directo y explica los términos difíciles',
    description: 'Demist transcribe tus clases de la universidad en directo, explica los términos difíciles en español y crea tus apuntes, glosario y tarjetas de estudio. Gratis, en el navegador.',
    signIn: 'Iniciar sesión', languageLabel: 'Idioma',
    h1: ['No vuelvas a', 'perderte en clase.'],
    sub: 'Graba tu clase: Demist la escribe en directo, explica los términos difíciles en el momento en que se dicen y después prepara tus apuntes, tu glosario y tus tarjetas. Todo en el idioma de la clase.',
    cta: 'Empezar gratis', ctaNote: 'En tu navegador, sin instalar nada y sin tarjeta.',
    demo: { subject: 'Microeconomía', before: '...así que la ', term: 'elasticidad de la demanda', after: ' aquí se refiere a...', label: 'Se acaba de decir', definition: 'Mide cuánto cambia la demanda cuando varía el precio o la renta.' },
    stepsTitle: 'Cómo funciona',
    steps: [
      ['Empieza a grabar', 'Abre Demist en el navegador cuando empiece la clase y pulsa el botón. El idioma se reconoce solo.'],
      ['Sigue la clase sin perderte', 'El texto aparece en directo y los términos técnicos se explican en una frase sencilla, en el idioma de la clase.'],
      ['Repasa lo importante', 'Al terminar tienes tus apuntes, tu glosario y tarjetas que vuelven a aparecer en el momento justo.'],
    ],
    featuresTitle: 'Todo lo que necesitas para seguir la clase y estudiar',
    features: [
      ['Apuntes completos', 'Títulos y puntos claros para repasar, con las fechas de entrega y las pistas sobre el examen en palabras del profesor.'],
      ['Glosario automático', 'Cada término explicado se guarda con su definición, sin que tengas que anotar nada.'],
      ['Tarjetas de estudio', 'Los términos se convierten en tarjetas que aparecen justo antes de que los olvides.'],
      ['Un botón para cuando te pierdes', 'Un clic marca el momento y vuelves a él después de clase.'],
      ['Clases en línea', 'También funciona con Zoom, Teams o Panopto abiertos en una pestaña de Chrome o Edge.'],
      ['Lectura cómoda', 'Fuentes Atkinson Hyperlegible y Lexend, espaciado, tonos de color y lectura en voz alta.'],
    ],
    faqTitle: 'Preguntas frecuentes',
    faq: [
      ['¿Demist es gratis?', 'Lo principal, sí: las explicaciones en directo, el glosario, las tarjetas y los apuntes de 3 clases al mes. Los primeros 7 días tienes Demist Pro sin tarjeta, con hasta 5 horas de grabación en el navegador. Después, una cuenta gratuita permite 3 grabaciones en el navegador. Sin suscripción, cada grabación en el navegador dura 10 minutos como máximo. Demist Pro quita ese límite y escribe los apuntes de todas las clases, por {m} al mes o {y} al año.'],
      ['¿Qué idiomas reconoce?', 'Español, inglés, francés, italiano, portugués y decenas más. Demist reconoce el idioma de la clase y escribe las explicaciones y los apuntes en ese idioma.'],
      ['¿Hay que instalar algo?', 'No, todo funciona en el navegador. También hay una aplicación gratuita para Windows, pero por ahora solo entiende clases en inglés.'],
      ['¿Los menús están en español?', 'Todavía no. Los menús de la aplicación están en inglés, pero la transcripción, las explicaciones y los apuntes salen en el idioma de tu clase.'],
      ['¿Qué pasa con la grabación?', 'En el navegador, el audio se envía a nuestro servidor para transcribirlo y después no se guarda. Pide permiso a tu profesor y consulta las normas de tu universidad antes de grabar.'],
    ],
    finalTitle: 'Llega a la próxima clase con ventaja.',
    footer: { about: 'Quiénes somos', support: 'Ayuda', privacy: 'Privacidad' },
  },
  it: {
    og: 'it_IT',
    title: 'Demist: trascrive le lezioni dal vivo e spiega i termini difficili',
    description: 'Demist trascrive le lezioni universitarie in tempo reale, spiega i termini difficili in italiano e prepara appunti, glossario e flashcard. Gratis, nel browser.',
    signIn: 'Accedi', languageLabel: 'Lingua',
    h1: ['Non perderti più', 'a lezione.'],
    sub: 'Registra la lezione: Demist la scrive in tempo reale, spiega i termini difficili nel momento in cui vengono detti e poi prepara appunti, glossario e flashcard. Tutto nella lingua della lezione.',
    cta: 'Inizia gratis', ctaNote: 'Nel browser, senza installare nulla e senza carta.',
    demo: { subject: 'Microeconomia', before: '...quindi l’', term: 'elasticità della domanda', after: ' qui indica...', label: 'Appena detto', definition: 'Misura quanto cambia la domanda quando variano il prezzo o il reddito.' },
    stepsTitle: 'Come funziona',
    steps: [
      ['Avvia la registrazione', 'Apri Demist nel browser all’inizio della lezione e premi il pulsante. La lingua viene riconosciuta da sola.'],
      ['Segui senza perdere il filo', 'Il testo compare in tempo reale e i termini tecnici sono spiegati con una frase semplice, nella lingua della lezione.'],
      ['Ripassa quello che conta', 'Dopo la lezione trovi gli appunti, il glossario e le flashcard, che tornano al momento giusto.'],
    ],
    featuresTitle: 'Tutto quello che serve per seguire e ripassare',
    features: [
      ['Appunti completi', 'Titoli e punti chiari da ripassare, con le scadenze e i suggerimenti per l’esame nelle parole del docente.'],
      ['Glossario automatico', 'Ogni termine spiegato viene salvato con la sua definizione, senza dover scrivere nulla.'],
      ['Flashcard', 'I termini diventano flashcard che ricompaiono poco prima che tu li dimentichi.'],
      ['Un pulsante per quando ti perdi', 'Un clic segna il momento, e ci torni dopo la lezione.'],
      ['Lezioni online', 'Funziona anche con Zoom, Teams o Panopto aperti in una scheda di Chrome o Edge.'],
      ['Lettura comoda', 'Caratteri Atkinson Hyperlegible e Lexend, spaziatura, tinte e lettura ad alta voce.'],
    ],
    faqTitle: 'Domande frequenti',
    faq: [
      ['Demist è gratis?', 'La parte principale sì: spiegazioni in tempo reale, glossario, flashcard e appunti per 3 lezioni al mese. Nei primi 7 giorni hai Demist Pro senza carta, con un massimo di 5 ore di registrazione nel browser. Dopo, un account gratuito permette 3 registrazioni nel browser. Senza abbonamento, ogni registrazione nel browser dura al massimo 10 minuti. Demist Pro toglie questo limite e scrive gli appunti di ogni lezione, a {m} al mese o {y} all’anno.'],
      ['Quali lingue riconosce?', 'Italiano, inglese, francese, spagnolo, tedesco e decine di altre. Demist riconosce la lingua della lezione e scrive spiegazioni e appunti in quella lingua.'],
      ['Bisogna installare qualcosa?', 'No, funziona tutto nel browser. Esiste anche un’app gratuita per Windows, ma per ora capisce solo lezioni in inglese.'],
      ['I menu sono in italiano?', 'Non ancora. I menu dell’app sono in inglese, ma trascrizione, spiegazioni e appunti sono nella lingua della tua lezione.'],
      ['Che fine fa la registrazione?', 'Nel browser l’audio viene inviato al nostro server per la trascrizione e poi non viene conservato. Chiedi il permesso al docente e controlla le regole della tua università prima di registrare.'],
    ],
    finalTitle: 'Arriva alla prossima lezione già un passo avanti.',
    footer: { about: 'Chi siamo', support: 'Assistenza', privacy: 'Privacy' },
  },
  de: {
    og: 'de_DE',
    title: 'Demist: Vorlesungen live mitschreiben und Fachbegriffe verstehen',
    description: 'Demist schreibt deine Vorlesung live mit, erklärt schwierige Fachbegriffe auf Deutsch und erstellt Notizen, Glossar und Karteikarten. Kostenlos im Browser.',
    signIn: 'Anmelden', languageLabel: 'Sprache',
    h1: ['Verliere nie wieder', 'den Faden in der Vorlesung.'],
    sub: 'Nimm deine Vorlesung auf: Demist schreibt live mit, erklärt schwierige Begriffe in dem Moment, in dem sie fallen, und erstellt danach Notizen, Glossar und Karteikarten. Alles in der Sprache der Vorlesung.',
    cta: 'Kostenlos starten', ctaNote: 'Im Browser, ohne Installation und ohne Kreditkarte.',
    demo: { subject: 'Mikroökonomie', before: '...die ', term: 'Nachfrageelastizität', after: ' beschreibt hier...', label: 'Gerade gesagt', definition: 'Gibt an, wie stark sich die Nachfrage ändert, wenn sich Preis oder Einkommen ändern.' },
    stepsTitle: 'So funktioniert es',
    steps: [
      ['Aufnahme starten', 'Öffne Demist zu Beginn der Vorlesung im Browser und drücke den Knopf. Die Sprache wird automatisch erkannt.'],
      ['Dranbleiben', 'Der Text erscheint live, und Fachbegriffe werden in einem einfachen Satz erklärt, in der Sprache der Vorlesung.'],
      ['Das Wichtige wiederholen', 'Nach der Vorlesung warten Notizen, Glossar und Karteikarten, die zum richtigen Zeitpunkt wiederkommen.'],
    ],
    featuresTitle: 'Alles, was du zum Mitkommen und Lernen brauchst',
    features: [
      ['Vollständige Notizen', 'Überschriften und klare Punkte zum Lernen, mit Fristen und Prüfungshinweisen im Wortlaut der Lehrperson.'],
      ['Automatisches Glossar', 'Jeder erklärte Begriff wird mit Definition gespeichert, ohne dass du etwas aufschreiben musst.'],
      ['Karteikarten', 'Aus Begriffen werden Karteikarten, die kurz vor dem Vergessen wieder auftauchen.'],
      ['Ein Knopf, wenn du den Faden verlierst', 'Ein Klick markiert die Stelle, und du kehrst nach der Vorlesung dorthin zurück.'],
      ['Online-Vorlesungen', 'Funktioniert auch mit Zoom, Teams oder Panopto in einem Tab von Chrome oder Edge.'],
      ['Angenehm lesen', 'Schriften Atkinson Hyperlegible und Lexend, Abstände, Farbtöne und Vorlesefunktion.'],
    ],
    faqTitle: 'Häufige Fragen',
    faq: [
      ['Ist Demist kostenlos?', 'Im Kern ja: Erklärungen in Echtzeit, Glossar, Karteikarten und Notizen für 3 Vorlesungen im Monat. In den ersten 7 Tagen hast du Demist Pro ohne Kreditkarte, mit bis zu 5 Stunden Aufnahme im Browser. Danach sind mit einem kostenlosen Konto 3 Aufnahmen im Browser möglich. Ohne Abo dauert jede Aufnahme im Browser höchstens 10 Minuten. Demist Pro hebt diese Grenze auf und schreibt Notizen zu jeder Vorlesung, für {m} im Monat oder {y} im Jahr.'],
      ['Welche Sprachen werden erkannt?', 'Deutsch, Englisch, Französisch, Spanisch, Italienisch und Dutzende weitere. Demist erkennt die Sprache der Vorlesung und schreibt Erklärungen und Notizen in dieser Sprache.'],
      ['Muss ich etwas installieren?', 'Nein, alles läuft im Browser. Es gibt auch eine kostenlose Windows-App, sie versteht aber bisher nur Vorlesungen auf Englisch.'],
      ['Sind die Menüs auf Deutsch?', 'Noch nicht. Die Menüs der App sind auf Englisch, aber Mitschrift, Erklärungen und Notizen sind in der Sprache deiner Vorlesung.'],
      ['Was passiert mit der Aufnahme?', 'Im Browser wird der Ton zum Mitschreiben an unseren Server geschickt und danach nicht aufbewahrt. Bitte hol vorher die Erlaubnis der Lehrperson ein und prüfe die Regeln deiner Hochschule.'],
    ],
    finalTitle: 'Geh mit einem Vorsprung in die nächste Vorlesung.',
    footer: { about: 'Über uns', support: 'Hilfe', privacy: 'Datenschutz' },
  },
  pt: {
    og: 'pt_PT',
    title: 'Demist: transcreve aulas em tempo real e explica os termos difíceis',
    description: 'Demist transcreve as aulas da universidade em tempo real, explica os termos difíceis em português e cria notas, glossário e cartões de estudo. Grátis, no navegador.',
    signIn: 'Entrar', languageLabel: 'Idioma',
    h1: ['Nunca mais se perca', 'numa aula.'],
    sub: 'Grave a aula: o Demist escreve tudo em tempo real, explica os termos difíceis no momento em que são ditos e depois prepara as notas, o glossário e os cartões de estudo. Tudo na língua da aula.',
    cta: 'Começar grátis', ctaNote: 'No navegador, sem instalar nada e sem cartão.',
    demo: { subject: 'Microeconomia', before: '...portanto, a ', term: 'elasticidade da procura', after: ' aqui refere-se a...', label: 'Acabou de ser dito', definition: 'Mede quanto a procura muda quando o preço ou o rendimento variam.' },
    stepsTitle: 'Como funciona',
    steps: [
      ['Comece a gravar', 'Abra o Demist no navegador no início da aula e carregue no botão. A língua é reconhecida automaticamente.'],
      ['Acompanhe sem se perder', 'O texto aparece em tempo real e os termos técnicos são explicados numa frase simples, na língua da aula.'],
      ['Reveja o que importa', 'Depois da aula encontra as notas, o glossário e cartões que voltam a aparecer na altura certa.'],
    ],
    featuresTitle: 'Tudo o que precisa para acompanhar e estudar',
    features: [
      ['Notas completas da aula', 'Títulos e pontos claros para rever, com prazos e dicas de exame nas palavras do professor.'],
      ['Glossário automático', 'Cada termo explicado fica guardado com a definição, sem ter de anotar nada.'],
      ['Cartões de estudo', 'Os termos tornam-se cartões que aparecem pouco antes de os esquecer.'],
      ['Um botão para quando se perde', 'Um clique marca o momento, e volta a ele depois da aula.'],
      ['Aulas online', 'Também funciona com Zoom, Teams ou Panopto abertos num separador do Chrome ou do Edge.'],
      ['Leitura confortável', 'Letras Atkinson Hyperlegible e Lexend, espaçamento, tons de cor e leitura em voz alta.'],
    ],
    faqTitle: 'Perguntas frequentes',
    faq: [
      ['O Demist é grátis?', 'O essencial, sim: explicações em tempo real, glossário, cartões e notas de 3 aulas por mês. Nos primeiros 7 dias tem o Demist Pro sem cartão, com até 5 horas de gravação no navegador. Depois, uma conta gratuita permite 3 gravações no navegador. Sem subscrição, cada gravação no navegador dura no máximo 10 minutos. O Demist Pro retira esse limite e escreve as notas de todas as aulas, por {m} por mês ou {y} por ano.'],
      ['Que línguas reconhece?', 'Português, inglês, espanhol, francês, italiano e dezenas de outras. O Demist reconhece a língua da aula e escreve as explicações e as notas nessa língua.'],
      ['É preciso instalar alguma coisa?', 'Não, tudo funciona no navegador. Há também uma aplicação gratuita para Windows, mas por agora só entende aulas em inglês.'],
      ['Os menus estão em português?', 'Ainda não. Os menus da aplicação estão em inglês, mas a transcrição, as explicações e as notas saem na língua da sua aula.'],
      ['O que acontece à gravação?', 'No navegador, o som é enviado para o nosso servidor para ser transcrito e depois não é guardado. Peça autorização ao professor e consulte as regras da sua universidade antes de gravar.'],
    ],
    finalTitle: 'Chegue à próxima aula um passo à frente.',
    footer: { about: 'Sobre nós', support: 'Ajuda', privacy: 'Privacidade' },
  },
  nl: {
    og: 'nl_NL',
    title: 'Demist: je college live uitgeschreven, met moeilijke begrippen uitgelegd',
    description: 'Demist schrijft je hoorcollege live uit, legt moeilijke begrippen uit in het Nederlands en maakt je aantekeningen, begrippenlijst en flashcards. Gratis in je browser.',
    signIn: 'Inloggen', languageLabel: 'Taal',
    h1: ['Raak nooit meer', 'de draad kwijt in een college.'],
    sub: 'Neem je college op: Demist schrijft live mee, legt moeilijke begrippen uit op het moment dat ze vallen en maakt daarna je aantekeningen, begrippenlijst en flashcards. Alles in de taal van het college.',
    cta: 'Gratis beginnen', ctaNote: 'In je browser, zonder installatie en zonder betaalkaart.',
    demo: { subject: 'Micro-economie', before: '...dus de ', term: 'prijselasticiteit van de vraag', after: ' geeft hier aan...', label: 'Net gezegd', definition: 'Geeft aan hoe sterk de vraag verandert als de prijs verandert.' },
    stepsTitle: 'Zo werkt het',
    steps: [
      ['Start de opname', 'Open Demist in je browser aan het begin van het college en druk op de knop. De taal wordt vanzelf herkend.'],
      ['Blijf bij de les', 'De tekst verschijnt live en vakbegrippen worden uitgelegd in één eenvoudige zin, in de taal van het college.'],
      ['Herhaal wat telt', 'Na het college staan je aantekeningen, begrippenlijst en flashcards klaar. De kaarten komen op het juiste moment terug.'],
    ],
    featuresTitle: 'Alles om het college te volgen en te leren',
    features: [
      ['Volledige aantekeningen', 'Kopjes en duidelijke punten om te leren, met deadlines en tentamentips in de woorden van de docent.'],
      ['Automatische begrippenlijst', 'Elk uitgelegd begrip wordt met definitie bewaard, zonder dat je iets hoeft op te schrijven.'],
      ['Flashcards', 'Begrippen worden flashcards die terugkomen vlak voordat je ze vergeet.'],
      ['Een knop voor als je het kwijt bent', 'Eén klik markeert het moment, en na het college ga je ernaar terug.'],
      ['Online colleges', 'Werkt ook met Zoom, Teams of Panopto in een tabblad van Chrome of Edge.'],
      ['Prettig lezen', 'Lettertypes Atkinson Hyperlegible en Lexend, ruimere regels, kleurtinten en voorlezen.'],
    ],
    faqTitle: 'Veelgestelde vragen',
    faq: [
      ['Is Demist gratis?', 'De kern wel: live uitleg, je begrippenlijst, flashcards en aantekeningen voor 3 colleges per maand. De eerste 7 dagen heb je Demist Pro zonder betaalkaart, met maximaal 5 uur opname in de browser. Daarna kun je met een gratis account 3 opnames in de browser maken. Zonder abonnement duurt elke opname in de browser maximaal 10 minuten. Demist Pro haalt die grens weg en schrijft aantekeningen voor elk college, voor {m} per maand of {y} per jaar.'],
      ['Welke talen herkent het?', 'Nederlands, Engels, Frans, Duits, Spaans en tientallen andere. Demist herkent de taal van het college en schrijft de uitleg en aantekeningen in die taal.'],
      ['Moet ik iets installeren?', 'Nee, alles werkt in de browser. Er is ook een gratis Windows-app, maar die begrijpt voorlopig alleen Engelstalige colleges.'],
      ['Zijn de menu’s in het Nederlands?', 'Nog niet. De menu’s van de app zijn in het Engels, maar de tekst, uitleg en aantekeningen zijn in de taal van je college.'],
      ['Wat gebeurt er met de opname?', 'In de browser gaat het geluid naar onze server om uitgeschreven te worden en daarna wordt het niet bewaard. Vraag je docent om toestemming en bekijk de regels van je universiteit voordat je opneemt.'],
    ],
    finalTitle: 'Begin je volgende college met een voorsprong.',
    footer: { about: 'Over ons', support: 'Hulp', privacy: 'Privacy' },
  },
  pl: {
    og: 'pl_PL',
    title: 'Demist: zapis wykładu na żywo z wyjaśnieniem trudnych pojęć',
    description: 'Demist zapisuje wykład na żywo, wyjaśnia trudne pojęcia po polsku i tworzy notatki, słowniczek i fiszki. Za darmo, w przeglądarce.',
    signIn: 'Zaloguj się', languageLabel: 'Język',
    h1: ['Już nigdy', 'nie zgubisz się na wykładzie.'],
    sub: 'Nagraj wykład: Demist zapisuje go na żywo, wyjaśnia trudne pojęcia w chwili, gdy padają, a potem przygotowuje notatki, słowniczek i fiszki. Wszystko w języku wykładu.',
    cta: 'Zacznij za darmo', ctaNote: 'W przeglądarce, bez instalacji i bez karty.',
    demo: { subject: 'Mikroekonomia', before: '...czyli ', term: 'elastyczność popytu', after: ' oznacza tutaj...', label: 'Przed chwilą', definition: 'Pokazuje, jak mocno popyt reaguje na zmianę ceny lub dochodu.' },
    stepsTitle: 'Jak to działa',
    steps: [
      ['Włącz nagrywanie', 'Otwórz Demist w przeglądarce na początku wykładu i naciśnij przycisk. Język zostanie rozpoznany automatycznie.'],
      ['Nadążaj za wykładem', 'Tekst pojawia się na żywo, a specjalistyczne pojęcia są wyjaśniane jednym prostym zdaniem, w języku wykładu.'],
      ['Powtarzaj to, co ważne', 'Po wykładzie czekają notatki, słowniczek i fiszki, które wracają w odpowiednim momencie.'],
    ],
    featuresTitle: 'Wszystko, czego potrzebujesz, żeby nadążać i się uczyć',
    features: [
      ['Pełne notatki z wykładu', 'Nagłówki i jasne punkty do powtórki, a terminy i wskazówki do egzaminu słowami wykładowcy.'],
      ['Automatyczny słowniczek', 'Każde wyjaśnione pojęcie zapisuje się z definicją. Nie musisz nic notować.'],
      ['Fiszki', 'Pojęcia zamieniają się w fiszki, które wracają tuż przed tym, jak je zapomnisz.'],
      ['Przycisk na chwilę zagubienia', 'Jedno kliknięcie zaznacza moment, do którego wrócisz po wykładzie.'],
      ['Wykłady online', 'Działa też z Zoomem, Teams lub Panopto w karcie przeglądarki Chrome albo Edge.'],
      ['Wygodne czytanie', 'Czcionki Atkinson Hyperlegible i Lexend, odstępy, odcienie tła i czytanie na głos.'],
    ],
    faqTitle: 'Częste pytania',
    faq: [
      ['Czy Demist jest darmowy?', 'W podstawowym zakresie tak: wyjaśnienia na żywo, słowniczek, fiszki i notatki z 3 wykładów miesięcznie. Przez pierwsze 7 dni masz Demist Pro bez podawania karty, z limitem 5 godzin nagrań w przeglądarce. Potem darmowe konto pozwala na 3 nagrania w przeglądarce. Bez subskrypcji każde nagranie w przeglądarce trwa maksymalnie 10 minut. Demist Pro znosi ten limit i tworzy notatki z każdego wykładu, za {m} miesięcznie lub {y} rocznie.'],
      ['Jakie języki rozpoznaje?', 'Polski, angielski, niemiecki, francuski, hiszpański i dziesiątki innych. Demist rozpoznaje język wykładu i w tym języku pisze wyjaśnienia oraz notatki.'],
      ['Czy trzeba coś instalować?', 'Nie, wszystko działa w przeglądarce. Jest też darmowa aplikacja na Windows, ale na razie rozumie tylko wykłady po angielsku.'],
      ['Czy menu jest po polsku?', 'Jeszcze nie. Menu aplikacji jest po angielsku, ale zapis, wyjaśnienia i notatki są w języku twojego wykładu.'],
      ['Co się dzieje z nagraniem?', 'W przeglądarce dźwięk trafia na nasz serwer, gdzie zostaje zamieniony na tekst, i nie jest później przechowywany. Przed nagrywaniem poproś wykładowcę o zgodę i sprawdź zasady swojej uczelni.'],
    ],
    finalTitle: 'Na następny wykład przyjdź o krok do przodu.',
    footer: { about: 'O nas', support: 'Pomoc', privacy: 'Prywatność' },
  },
  el: {
    og: 'el_GR',
    title: 'Demist: η διάλεξη σε κείμενο ζωντανά, με εξήγηση των δύσκολων όρων',
    description: 'Το Demist γράφει τη διάλεξη ζωντανά, εξηγεί τους δύσκολους όρους στα ελληνικά και φτιάχνει σημειώσεις, γλωσσάρι και κάρτες μελέτης. Δωρεάν, στον browser.',
    signIn: 'Σύνδεση', languageLabel: 'Γλώσσα',
    h1: ['Μη χαθείς ποτέ ξανά', 'σε διάλεξη.'],
    sub: 'Ηχογράφησε τη διάλεξη: το Demist τη γράφει ζωντανά, εξηγεί τους δύσκολους όρους τη στιγμή που ακούγονται και μετά ετοιμάζει σημειώσεις, γλωσσάρι και κάρτες μελέτης. Όλα στη γλώσσα της διάλεξης.',
    cta: 'Ξεκίνα δωρεάν', ctaNote: 'Στον browser σου, χωρίς εγκατάσταση και χωρίς κάρτα.',
    demo: { subject: 'Μικροοικονομική', before: '...άρα η ', term: 'ελαστικότητα της ζήτησης', after: ' εδώ σημαίνει...', label: 'Μόλις ακούστηκε', definition: 'Δείχνει πόσο αλλάζει η ζήτηση όταν αλλάζει η τιμή ή το εισόδημα.' },
    stepsTitle: 'Πώς λειτουργεί',
    steps: [
      ['Ξεκίνα την ηχογράφηση', 'Άνοιξε το Demist στον browser στην αρχή της διάλεξης και πάτα το κουμπί. Η γλώσσα αναγνωρίζεται αυτόματα.'],
      ['Παρακολούθησε χωρίς να χάνεσαι', 'Το κείμενο εμφανίζεται ζωντανά και οι επιστημονικοί όροι εξηγούνται με μία απλή πρόταση, στη γλώσσα της διάλεξης.'],
      ['Επανάλαβε ό,τι έχει σημασία', 'Μετά τη διάλεξη σε περιμένουν οι σημειώσεις, το γλωσσάρι και οι κάρτες, που επιστρέφουν την κατάλληλη στιγμή.'],
    ],
    featuresTitle: 'Όλα όσα χρειάζεσαι για να παρακολουθείς και να μελετάς',
    features: [
      ['Πλήρεις σημειώσεις', 'Τίτλοι και καθαρά σημεία για επανάληψη, με τις προθεσμίες και τις υποδείξεις για την εξέταση στα λόγια του διδάσκοντα.'],
      ['Αυτόματο γλωσσάρι', 'Κάθε όρος που εξηγείται αποθηκεύεται με τον ορισμό του, χωρίς να γράψεις τίποτα.'],
      ['Κάρτες μελέτης', 'Οι όροι γίνονται κάρτες που εμφανίζονται λίγο πριν τους ξεχάσεις.'],
      ['Κουμπί για όταν χάνεσαι', 'Ένα κλικ σημειώνει τη στιγμή και επιστρέφεις σε αυτή μετά τη διάλεξη.'],
      ['Διαδικτυακές διαλέξεις', 'Λειτουργεί και με Zoom, Teams ή Panopto σε καρτέλα του Chrome ή του Edge.'],
      ['Άνετη ανάγνωση', 'Ρύθμιση αποστάσεων στο κείμενο, χρωματικοί τόνοι και ανάγνωση με φωνή.'],
    ],
    faqTitle: 'Συχνές ερωτήσεις',
    faq: [
      ['Είναι δωρεάν το Demist;', 'Τα βασικά, ναι: οι εξηγήσεις σε πραγματικό χρόνο, το γλωσσάρι, οι κάρτες και οι σημειώσεις για 3 διαλέξεις τον μήνα. Τις πρώτες 7 ημέρες έχεις το Demist Pro χωρίς κάρτα, με έως 5 ώρες ηχογράφησης στον browser. Μετά, ένας δωρεάν λογαριασμός επιτρέπει 3 ηχογραφήσεις στον browser. Χωρίς συνδρομή, κάθε ηχογράφηση στον browser διαρκεί έως 10 λεπτά. Το Demist Pro καταργεί αυτό το όριο και γράφει σημειώσεις για κάθε διάλεξη, με {m} τον μήνα ή {y} τον χρόνο.'],
      ['Ποιες γλώσσες αναγνωρίζει;', 'Ελληνικά, αγγλικά, γαλλικά, γερμανικά, ιταλικά και δεκάδες άλλες. Το Demist αναγνωρίζει τη γλώσσα της διάλεξης και γράφει τις εξηγήσεις και τις σημειώσεις σε αυτή.'],
      ['Πρέπει να εγκαταστήσω κάτι;', 'Όχι, όλα λειτουργούν στον browser. Υπάρχει και δωρεάν εφαρμογή για Windows, αλλά προς το παρόν καταλαβαίνει μόνο διαλέξεις στα αγγλικά.'],
      ['Είναι τα μενού στα ελληνικά;', 'Όχι ακόμα. Τα μενού της εφαρμογής είναι στα αγγλικά, αλλά το κείμενο, οι εξηγήσεις και οι σημειώσεις είναι στη γλώσσα της διάλεξής σου.'],
      ['Τι γίνεται με την ηχογράφηση;', 'Στον browser ο ήχος στέλνεται στον διακομιστή μας για να γίνει κείμενο και μετά δεν διατηρείται. Ζήτησε την άδεια του διδάσκοντα και δες τους κανόνες του πανεπιστημίου σου πριν ηχογραφήσεις.'],
    ],
    finalTitle: 'Πήγαινε στην επόμενη διάλεξη ένα βήμα μπροστά.',
    footer: { about: 'Σχετικά με εμάς', support: 'Βοήθεια', privacy: 'Απόρρητο' },
  },
  tr: {
    og: 'tr_TR',
    title: 'Demist: dersi canlı yazıya döker, zor terimleri açıklar',
    description: 'Demist üniversite dersini canlı olarak yazıya döker, zor terimleri Türkçe açıklar ve ders notlarını, sözlüğünü ve çalışma kartlarını hazırlar. Ücretsiz, tarayıcıda.',
    signIn: 'Giriş yap', languageLabel: 'Dil',
    h1: ['Derste bir daha', 'asla kaybolma.'],
    sub: 'Dersini kaydet: Demist canlı olarak yazıya döker, zor terimleri söylendiği anda açıklar, ardından notlarını, sözlüğünü ve çalışma kartlarını hazırlar. Hepsi dersin dilinde.',
    cta: 'Ücretsiz başla', ctaNote: 'Tarayıcında, kurulum ve kart gerekmeden.',
    demo: { subject: 'Mikroekonomi', before: '...yani ', term: 'talep esnekliği', after: ' burada şunu ifade eder...', label: 'Az önce söylendi', definition: 'Fiyat veya gelir değiştiğinde talebin ne kadar değiştiğini gösterir.' },
    stepsTitle: 'Nasıl çalışır',
    steps: [
      ['Kaydı başlat', 'Ders başlarken Demist’i tarayıcında aç ve düğmeye bas. Dil kendiliğinden tanınır.'],
      ['Kopmadan takip et', 'Metin canlı olarak görünür, teknik terimler dersin dilinde tek ve sade bir cümleyle açıklanır.'],
      ['Önemli olanı tekrar et', 'Dersten sonra notların, sözlüğün ve doğru zamanda karşına çıkan kartların hazır olur.'],
    ],
    featuresTitle: 'Dersi takip etmek ve çalışmak için gereken her şey',
    features: [
      ['Eksiksiz ders notları', 'Tekrar için başlıklar ve net maddeler, teslim tarihleri ve sınav ipuçları hocanın kendi sözleriyle.'],
      ['Otomatik sözlük', 'Açıklanan her terim tanımıyla birlikte kaydedilir, senin bir şey yazman gerekmez.'],
      ['Çalışma kartları', 'Terimler, sen unutmadan hemen önce karşına çıkan kartlara dönüşür.'],
      ['Koptuğun an için düğme', 'Tek tıkla o anı işaretle, dersten sonra oraya dön.'],
      ['Çevrimiçi dersler', 'Chrome veya Edge sekmesinde açık olan Zoom, Teams ya da Panopto ile de çalışır.'],
      ['Rahat okuma', 'Atkinson Hyperlegible ve Lexend yazı tipleri, aralık ayarı, renk tonları ve sesli okuma.'],
    ],
    faqTitle: 'Sık sorulan sorular',
    faq: [
      ['Demist ücretsiz mi?', 'Temel özellikler ücretsiz: canlı açıklamalar, sözlük, kartlar ve ayda 3 ders için not. İlk 7 gün kart bilgisi vermeden Demist Pro’yu kullanırsın, tarayıcıda en fazla 5 saat kayıtla. Sonrasında ücretsiz hesapla tarayıcıda 3 kayıt yapılabilir. Abonelik olmadan tarayıcıdaki her kayıt en fazla 10 dakika sürer. Demist Pro bu sınırı kaldırır ve her ders için not hazırlar. Fiyatı ayda {m} veya yılda {y}.'],
      ['Hangi dilleri tanıyor?', 'Türkçe, İngilizce, Almanca, Fransızca, İspanyolca ve onlarca dil daha. Demist dersin dilini tanır, açıklamaları ve notları o dilde yazar.'],
      ['Bir şey kurmam gerekiyor mu?', 'Hayır, her şey tarayıcıda çalışır. Ücretsiz bir Windows uygulaması da var, ama şimdilik yalnızca İngilizce dersleri anlıyor.'],
      ['Menüler Türkçe mi?', 'Henüz değil. Uygulamanın menüleri İngilizce, ama metin, açıklamalar ve notlar dersinin dilinde olur.'],
      ['Ses kaydına ne oluyor?', 'Tarayıcıda ses, yazıya dökülmek üzere sunucumuza gönderilir ve sonrasında saklanmaz. Kayıttan önce hocandan izin al ve üniversitenin kurallarına bak.'],
    ],
    finalTitle: 'Bir sonraki derse bir adım önde başla.',
    footer: { about: 'Hakkımızda', support: 'Destek', privacy: 'Gizlilik' },
  },
  ro: {
    og: 'ro_RO',
    title: 'Demist: cursul transcris în timp real, cu termenii dificili explicați',
    description: 'Demist transcrie cursurile în timp real, explică termenii dificili în română și îți pregătește notițele, glosarul și cardurile de studiu. Gratuit, în browser.',
    signIn: 'Autentificare', languageLabel: 'Limbă',
    h1: ['Nu te mai pierde niciodată', 'la curs.'],
    sub: 'Înregistrează cursul: Demist îl scrie în timp real, explică termenii dificili chiar când sunt rostiți, apoi îți pregătește notițele, glosarul și cardurile de studiu. Totul în limba cursului.',
    cta: 'Începe gratuit', ctaNote: 'În browser, fără instalare și fără card.',
    demo: { subject: 'Microeconomie', before: '...deci ', term: 'elasticitatea cererii', after: ' se referă aici la...', label: 'Tocmai s-a spus', definition: 'Arată cât de mult se schimbă cererea când se modifică prețul sau venitul.' },
    stepsTitle: 'Cum funcționează',
    steps: [
      ['Pornește înregistrarea', 'Deschide Demist în browser la începutul cursului și apasă butonul. Limba este recunoscută automat.'],
      ['Urmărește fără să pierzi firul', 'Textul apare în timp real, iar termenii tehnici sunt explicați într-o propoziție simplă, în limba cursului.'],
      ['Repetă ce contează', 'După curs găsești notițele, glosarul și cardurile, care revin la momentul potrivit.'],
    ],
    featuresTitle: 'Tot ce îți trebuie ca să ții pasul și să înveți',
    features: [
      ['Notițe complete', 'Titluri și idei clare pentru recapitulare, cu termenele și indiciile de examen în cuvintele profesorului.'],
      ['Glosar automat', 'Fiecare termen explicat se salvează cu definiția lui, fără să notezi nimic.'],
      ['Carduri de studiu', 'Termenii devin carduri care apar chiar înainte să îi uiți.'],
      ['Buton pentru când pierzi firul', 'Un clic marchează momentul, iar după curs revii la el.'],
      ['Cursuri online', 'Funcționează și cu Zoom, Teams sau Panopto deschise într-o filă din Chrome sau Edge.'],
      ['Citire confortabilă', 'Fonturile Atkinson Hyperlegible și Lexend, spațiere, nuanțe de culoare și citire cu voce tare.'],
    ],
    faqTitle: 'Întrebări frecvente',
    faq: [
      ['Este Demist gratuit?', 'În esență, da: explicațiile în timp real, glosarul, cardurile și notițele pentru 3 cursuri pe lună. În primele 7 zile ai Demist Pro fără card, cu până la 5 ore de înregistrare în browser. Apoi, un cont gratuit permite 3 înregistrări în browser. Fără abonament, fiecare înregistrare în browser durează cel mult 10 minute. Demist Pro elimină această limită și scrie notițe pentru fiecare curs, cu {m} pe lună sau {y} pe an.'],
      ['Ce limbi recunoaște?', 'Română, engleză, franceză, germană, italiană și zeci de alte limbi. Demist recunoaște limba cursului și scrie explicațiile și notițele în acea limbă.'],
      ['Trebuie să instalez ceva?', 'Nu, totul funcționează în browser. Există și o aplicație gratuită pentru Windows, dar deocamdată înțelege doar cursuri în engleză.'],
      ['Meniurile sunt în română?', 'Încă nu. Meniurile aplicației sunt în engleză, dar transcrierea, explicațiile și notițele sunt în limba cursului tău.'],
      ['Ce se întâmplă cu înregistrarea?', 'În browser, sunetul este trimis la serverul nostru pentru transcriere și apoi nu este păstrat. Cere acordul profesorului și verifică regulile universității înainte să înregistrezi.'],
    ],
    finalTitle: 'Mergi la următorul curs cu un pas înainte.',
    footer: { about: 'Despre noi', support: 'Ajutor', privacy: 'Confidențialitate' },
  },
}
