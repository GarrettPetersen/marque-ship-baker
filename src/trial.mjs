export const TRIAL_PATH = "scenarios/sea-trial.json";

export function createSeaTrial({ packId, name, baseShipSlug, sails, oars, cannons = 2 }) {
  const id = suffix => `${packId}:${suffix}`;
  const captain = id("captain");
  const texts = {
    [id("trial")]: `${name} Sea Trial`,
    [id("location")]: "An imagined bay in the Ionian Sea",
    [captain]: "Captain of the trial ship",
    [id("home")]: "Trial ship",
    [id("rival")]: "Guard ship",
    [id("home-division")]: "Trial crew",
    [id("rival-division")]: "Bay guard",
    [id("opening")]: oars
      ? sails.length ? "The wind is steady. Let us try her under sail and oar." : "Take your oars. Let us see how she answers the helm."
      : "The wind is steady. Let us see how she handles under sail.",
    [id("victory")]: "She answered the helm well. Take her back to harbour.",
    [id("defeat")]: "That was a hard trial. We shall try again with another tide.",
    [id("draw")]: "The trial is over. We have learned what we came to learn."
  };
  const speech = outcome => [{ mode: "address", speakerId: captain, listenerId: null, textKey: id(outcome) }];
  function side(suffix, name, color, headingRad, longitudeDeg, shipSlug, factionId, commander, cannons) {
    return {
      id: id(suffix), name, shortName: name, nameKey: id(suffix), color, headingRad,
      squadrons: [{
        id: id(`${suffix}-division`), name, nameKey: id(`${suffix}-division`), commander,
        longitudeDeg, latitudeDeg: 38.5, count: 1, frontage: 1, tacticalSize: 1, tacticalFrontage: 1,
        tacticalRowSpacingPx: 210, tacticalColumnSpacingPx: 220,
        shipGroups: [{ shipSlug, count: 1, role: "line", factionId, cannons, portableWeaponItemIds: [] }]
      }]
    };
  }
  return {
    texts,
    scenario: {
      id: id("sea-trial"), title: texts[id("trial")], titleKey: id("trial"), mapLabelKey: id("trial"),
      date: "1522", location: texts[id("location")], locationKey: id("location"),
      selection: {
        marker: { longitudeDeg: 21.52, latitudeDeg: 38.5, shipSlug: baseShipSlug },
        commanders: [{
          id: captain, sideId: id("home"), squadronId: id("home-division"), shipSlug: baseShipSlug,
          portraitSrc: "assets/characters/historical-battles/lepanto/john-of-austria.png",
          portraitFacing: "right", nameKey: captain, shortNameKey: captain
        }],
        supportingCharacters: []
      },
      map: {
        id: id("bay"), width: 4200, height: 3880, latitudeDeg: 38.5,
        bounds: { minLongitudeDeg: 21, maxLongitudeDeg: 22, minLatitudeDeg: 38, maxLatitudeDeg: 39 },
        landPolygons: [[[[21, 38], [21.05, 38], [21.05, 39], [21, 39], [21, 38]]]],
        wind: { directionRad: Math.PI / 2, strength: 0.3 }
      },
      objectives: { escape: null },
      resolution: {
        timeLimitSeconds: 600,
        fleetBreak: { remainingRatio: 0.38, winnerShipRatio: 2, minimumSeconds: 90, resolutionSeconds: 8 }
      },
      strategy: { reserveReleaseSeconds: 12, counterparts: {} },
      dialogue: {
        [captain]: {
          opening: speech("opening"),
          closing: { victory: speech("victory"), defeat: speech("defeat"), draw: speech("draw") }
        }
      },
      sides: [
        side("home", texts[id("home")], "#4f8fba", -Math.PI / 4, 21.4, baseShipSlug, "venice", "Marco", cannons),
        side("rival", texts[id("rival")], "#c04b56", Math.PI, 21.75,
          baseShipSlug === "small-cog" ? "caravel" : "small-cog", "ottoman", "Kemal", 2)
      ]
    }
  };
}
