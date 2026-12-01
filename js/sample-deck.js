// Mitgeliefertes Beispiel-Deck im vorgegebenen Datenformat (Unicode-Formeln, ohne Gedankenstriche)

export const SAMPLE_DECK = {
  deck: 'Mikroökonomie Kapitel 1',
  fach: 'VWL',
  karten: [
    // Thema 1: Opportunitätskosten
    {
      id: 'mik1-01',
      typ: 'info',
      thema: 'Opportunitätskosten',
      titel: 'Was sind Opportunitätskosten?',
      text: 'Weil Zeit, Geld und Ressourcen knapp sind, schließt jede Entscheidung andere Möglichkeiten aus. Opportunitätskosten (Alternativkosten) sind der Wert der besten nicht gewählten Alternative.\n\nIn der VWL zählen nicht nur direkte Geldausgaben (explizite Kosten), sondern auch entgangene Erträge oder Freizeit (implizite Kosten).',
      beispiel: 'Wenn du statt einer bezahlten Schicht (60 €) für eine Klausur lernst, liegen deine Opportunitätskosten bei 60 €.'
    },
    {
      id: 'mik1-02',
      typ: 'frage',
      thema: 'Opportunitätskosten',
      bezug: 'mik1-01',
      frage: 'Worin unterscheiden sich explizite und implizite Kosten bei den Opportunitätskosten?',
      antwort: 'Explizite Kosten sind direkte Geldzahlungen. Implizite Kosten sind entgangene Erträge, die ohne Geldfluss entstehen (z. B. entgangener Lohn oder eigene Zeit).',
      erklaerung: 'Ökonomische Gesamtkosten = explizite Kosten + implizite Kosten. Erst zusammen zeigen sie die echten Kosten einer Entscheidung.'
    },
    {
      id: 'mik1-03',
      typ: 'lueckentext',
      thema: 'Opportunitätskosten',
      bezug: 'mik1-01',
      text: 'Opportunitätskosten sind der Wert der {{besten}} entgangenen Alternative, nicht die Summe aller möglichen Alternativen.',
      erklaerung: 'Man hätte ohnehin nur eine andere Option wählen können, deshalb zählt genau die beste Alternative.'
    },
    {
      id: 'mik1-04',
      typ: 'auswahl',
      thema: 'Opportunitätskosten',
      bezug: 'mik1-01',
      frage: 'Ein Konzertticket kostet 40 €. Alternativ könntest du in dieser Zeit 35 € verdienen. Wie hoch sind die gesamten ökonomischen Kosten des Konzertbesuchs?',
      optionen: [
        '35 €',
        '40 €',
        '75 €',
        '5 €'
      ],
      richtig: 2,
      erklaerung: 'Explizite Kosten (40 € Ticket) + implizite Kosten (35 € entgangener Lohn) = 75 €.'
    },

    // Thema 2: Nachfrage und Angebot
    {
      id: 'mik1-05',
      typ: 'info',
      thema: 'Nachfrage und Angebot',
      titel: 'Bewegung auf der Kurve vs. Verschiebung',
      text: 'Ändert sich der Preis p eines Gutes selbst, bewegen wir uns entlang der bestehenden Nachfragekurve Q(p). Ändert sich dagegen ein anderer Faktor (z. B. Einkommen, Präferenzen oder Preise verwandter Güter), verschiebt sich die gesamte Kurve.\n\nEin Marktgleichgewicht entsteht genau dort, wo Angebotsmenge und Nachfragemenge gleich sind: Qₛ(p*) = Q_d(p*).',
      beispiel: 'Steigt das Einkommen bei einem normalen Gut, verschiebt sich die Nachfragekurve nach rechts.'
    },
    {
      id: 'mik1-06',
      typ: 'auswahl',
      thema: 'Nachfrage und Angebot',
      bezug: 'mik1-05',
      frage: 'Der Preis für Kaffee sinkt deutlich. Was passiert im Diagramm der Kaffeenachfrage?',
      optionen: [
        'Die Nachfragekurve verschiebt sich nach rechts.',
        'Es entsteht eine Bewegung entlang der Nachfragekurve nach unten rechts.',
        'Die Nachfragekurve verschiebt sich nach links.',
        'Die Angebotskurve dreht sich vertikal.'
      ],
      richtig: 1,
      erklaerung: 'Eine reine Preisänderung des Gutes selbst führt immer zu einer Bewegung auf der bestehenden Kurve, nicht zu einer Verschiebung.'
    },
    {
      id: 'mik1-07',
      typ: 'rechnung',
      thema: 'Nachfrage und Angebot',
      bezug: 'mik1-05',
      aufgabe: 'Gegeben sind Nachfrage Q_d = 120 - 2p und Angebot Q_s = 20 + 3p. Berechne Gleichgewichtspreis p* und Gleichgewichtsmenge Q*.',
      schritte: [
        'Gleichgewichtsbedingung aufstellen: Q_d = Q_s',
        '120 - 2p = 20 + 3p',
        '100 = 5p → p* = 20',
        'p* in Q_d einsetzen: Q* = 120 - 2 × 20 = 80'
      ],
      ergebnis: 'p* = 20, Q* = 80',
      erklaerung: 'Probe über das Angebot: Q_s = 20 + 3 × 20 = 80. Beide Seiten stimmen überein.'
    },

    // Thema 3: Preiselastizität
    {
      id: 'mik1-08',
      typ: 'info',
      thema: 'Preiselastizität',
      titel: 'Preiselastizität der Nachfrage (ε)',
      text: 'Die Preiselastizität misst, um wie viel Prozent sich die nachgefragte Menge ändert, wenn der Preis um 1 % steigt:\n\nε = (%ΔQ) ÷ (%Δp) = (ΔQ ÷ Δp) × (p ÷ Q)\n\nIst |ε| > 1, nennt man die Nachfrage elastisch. Ist |ε| < 1, nennt man sie unelastisch. Bei |ε| = 1 ist sie einheitselastisch.',
      beispiel: 'Lebenswichtige Medikamente haben meist |ε| < 1 (unelastisch), während Luxusreisen oft |ε| > 1 (elastisch) reagieren.'
    },
    {
      id: 'mik1-09',
      typ: 'lueckentext',
      thema: 'Preiselastizität',
      bezug: 'mik1-08',
      text: 'Reagiert die Nachfragemenge prozentual stärker als der Preis (|ε| > 1), spricht man von einer {{elastischen}} Nachfrage.',
      erklaerung: 'Bei elastischer Nachfrage führt eine Preiserhöhung zu einem überproportionalen Mengenrückgang, sodass der Umsatz sinkt.'
    },
    {
      id: 'mik1-10',
      typ: 'rechnung',
      thema: 'Preiselastizität',
      bezug: 'mik1-08',
      aufgabe: 'Der Preis eines Tickets steigt von 10 € auf 12 € (+20 %). Die Nachfrage sinkt von 100 auf 90 Stück (-10 %). Berechne die Preiselastizität ε.',
      schritte: [
        'Prozentuale Preisänderung: %Δp = (12 - 10) ÷ 10 = +20 %',
        'Prozentuale Mengenänderung: %ΔQ = (90 - 100) ÷ 100 = -10 %',
        'Formel anwenden: ε = (-10 %) ÷ (+20 %) = -0,5'
      ],
      ergebnis: 'ε = -0,5 (unelastisch, da |ε| = 0,5 < 1)',
      erklaerung: 'Da |ε| < 1 gilt, steigt der Gesamtumsatz trotz kleinerer Verkaufsmenge von 1.000 € auf 1.080 €.'
    },
    {
      id: 'mik1-11',
      typ: 'frage',
      thema: 'Preiselastizität',
      bezug: 'mik1-08',
      frage: 'Wie verändert sich der Umsatz eines Unternehmens bei einer Preiserhöhung, wenn die Nachfrage unelastisch ist (|ε| < 1)?',
      antwort: 'Der Umsatz steigt, weil der prozentuale Mengenrückgang kleiner ist als die prozentuale Preiserhöhung.',
      erklaerung: 'Umsatz R = p × Q. Überwiegt der Preiseffekt den Mengeneffekt, wächst das Produkt p × Q.'
    },

    // Thema 4: Grenznutzen und Budgetgerade
    {
      id: 'mik1-12',
      typ: 'info',
      thema: 'Grenznutzen und Budgetgerade',
      titel: 'Abnehmender Grenznutzen und Haushaltsoptimum',
      text: 'Der Grenznutzen (MU) beschreibt den zusätzlichen Nutzen einer weiteren konsumierten Einheit. Nach dem 1. Gossenschen Gesetz nimmt der Grenznutzen mit steigender Menge ab.\n\nEin Haushalt mit Einkommen m und Preisen p₁, p₂ erfüllt die Budgetgerade: p₁·x₁ + p₂·x₂ ≤ m. Im Optimum gilt: MU₁ ÷ p₁ = MU₂ ÷ p₂.',
      beispiel: 'Das erste Glas Wasser nach dem Sport bringt sehr hohen Nutzen, das vierte Glas deutlich weniger.'
    },
    {
      id: 'mik1-13',
      typ: 'lueckentext',
      thema: 'Grenznutzen und Budgetgerade',
      bezug: 'mik1-12',
      text: 'Im Haushaltsoptimum muss der {{Grenznutzen}} pro ausgegebenem Euro bei allen konsumierten Gütern gleich groß sein.',
      erklaerung: 'Wäre MU₁ ÷ p₁ größer als MU₂ ÷ p₂, könnte der Haushalt seinen Gesamtnutzen erhöhen, indem er mehr von Gut 1 und weniger von Gut 2 kauft.'
    },
    {
      id: 'mik1-14',
      typ: 'rechnung',
      thema: 'Grenznutzen und Budgetgerade',
      bezug: 'mik1-12',
      aufgabe: 'Für die Nutzenfunktion U(x) = 10·√x beträgt der Nutzen bei x = 4 genau U(4) = 20 und bei x = 9 genau U(9) = 30. Bestimme den durchschnittlichen Grenznutzen je zusätzlicher Einheit in diesem Bereich.',
      schritte: [
        'Nutzenzuwachs berechnen: ΔU = U(9) - U(4) = 30 - 20 = 10',
        'Mengenzuwachs berechnen: Δx = 9 - 4 = 5',
        'Durchschnittlicher Grenznutzen: ΔU ÷ Δx = 10 ÷ 5 = 2'
      ],
      ergebnis: 'ΔU ÷ Δx = 2 Nutzeneinheiten pro Einheit x',
      erklaerung: 'Weil √x konkav wächst (mit √4 = 2 und √9 = 3), fällt der Zuwachs pro Einheit immer kleiner aus.'
    },
    {
      id: 'mik1-15',
      typ: 'auswahl',
      thema: 'Grenznutzen und Budgetgerade',
      bezug: 'mik1-12',
      frage: 'Welche Gleichung beschreibt die Budgetgerade für zwei Güter mit Mengen x₁, x₂, Preisen p₁, p₂ und Einkommen m?',
      optionen: [
        'p₁·x₁ + p₂·x₂ = m',
        '(x₁ + x₂)² = m',
        '∑(pᵢ ÷ xᵢ) = m',
        'p₁·x₂ - p₂·x₁ = m'
      ],
      richtig: 0,
      erklaerung: 'Die gesamten Ausgaben p₁·x₁ + p₂·x₂ entsprechen auf der Budgetgeraden genau dem verfügbaren Einkommen m.'
    }
  ]
};
