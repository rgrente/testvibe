/**
 * Fonctions pures de mise en page pour la visualisation de l'arbre
 * généalogique (Phase 2, tâche #21). Ne dépend d'aucun framework UI :
 * transforme un `FamilyTree` (@testvibe/core, lecture seule) en
 * structures prêtes à consommer par React Flow selon un profil desktop
 * ou mobile, ainsi que par la vue liste accessible.
 */
import type { FamilyTree } from "@testvibe/core";
import type { Edge, Node } from "@xyflow/react";

export interface PersonNodeData extends Record<string, unknown> {
  personId: number;
  label: string;
  birthName: string | null;
  isRoot: boolean;
  generation: number;
  gender: string | null;
  birthDate: string | null;
  deathDate: string | null;
  layoutProfile?: FamilyTreeLayoutProfile;
}

export interface UnionJunctionNodeData extends Record<string, unknown> {
  unionId: number;
}

export type PersonFlowNode = Node<PersonNodeData, "person">;
export type UnionJunctionFlowNode = Node<UnionJunctionNodeData, "unionJunction">;
export type ReactFlowGraphNode = PersonFlowNode | UnionJunctionFlowNode;

export type ReactFlowGraphEdge = Edge;

export interface OrthogonalSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "stem" | "bus" | "branch";
}

export interface RoutedFiliationTarget {
  personId: number;
  x: number;
  y: number;
  roles: string[];
}

export interface RoutedFiliationEdgeData extends Record<string, unknown> {
  segments: OrthogonalSegment[];
  bus: OrthogonalSegment;
  targets: RoutedFiliationTarget[];
}

export interface ReactFlowGraph {
  nodes: ReactFlowGraphNode[];
  edges: ReactFlowGraphEdge[];
}

export type FamilyTreeLayoutProfile = "desktop" | "mobile";

export const PERSON_NODE_WIDTH = 184;
export const GENERATION_ROW_HEIGHT = 140;
export const SIBLING_PITCH = 220;
export const PERSON_NODE_HEIGHT = 72;
export const LINK_OBSTACLE_MARGIN = 12;

const LAYOUT = {
  desktop: { generationRowHeight: GENERATION_ROW_HEIGHT, nodeColumnWidth: SIBLING_PITCH, unionPartnerGap: 300, personNodeHalfWidth: PERSON_NODE_WIDTH / 2 },
  mobile: { generationRowHeight: 112, nodeColumnWidth: 170, unionPartnerGap: 210, personNodeHalfWidth: 75 },
} as const;
/**
 * Décalage vertical fixe des handles latéraux d'une carte Person (cf.
 * `PersonNode`, `style={{ top: 20 }}`) : le point de jonction d'union
 * doit s'aligner sur ce même offset pour que le lien reste horizontal,
 * peu importe la hauteur réelle de la carte (avec ou sans dates).
 */
const PERSON_HANDLE_Y_OFFSET = 20;
/** Moitié de la taille du point de jonction (8px, cf. `UnionJunctionNode`). */
const JUNCTION_HALF_SIZE = 4;

const UNION_LINK_STYLE = { stroke: "#cbd5e1", strokeDasharray: "4 4" };

type FamilyTreeNode = FamilyTree["nodes"][number];

function personLabel(tree: FamilyTree, personId: number): string {
  const node = tree.nodes.find((n) => n.person.id === personId);
  if (!node) return `#${personId}`;
  return `${node.person.firstName} ${node.person.lastName}`.trim();
}

export function generationSemanticLabel(generation: number): string {
  if (generation === 0) return "MOI & FRATRIE";
  if (generation === -1) return "PARENTS";
  if (generation === -2) return "GRANDS-PARENTS";
  if (generation === -3) return "ARRIÈRE-GRANDS-PARENTS";
  if (generation <= -4) return `ASCENDANTS (G${generation})`;
  if (generation === 1) return "ENFANTS";
  if (generation === 2) return "PETITS-ENFANTS";
  if (generation === 3) return "ARRIÈRE-PETITS-ENFANTS";
  return `DESCENDANTS (G+${generation})`;
}

/** Numérotation stable de la référence, décalée si une ascendance dépasse G-2. */
export function generationDisplayNumber(generation: number, minGeneration = -2): number {
  const base = Math.min(-2, minGeneration);
  return generation - base + 1;
}

/** Accorde le libellé du nom de naissance selon le genre. */
export function formatBirthNameLabel(birthName: string, gender: string | null): string {
  if (gender === "M") return `né ${birthName}`;
  if (gender === "F") return `née ${birthName}`;
  return `né·e ${birthName}`;
}

/**
 * Ordre d'affichage par génération croissante, puis par date de naissance
 * (plutôt que par id) au sein d'une même génération — pour que les enfants
 * d'une fratrie apparaissent dans leur ordre de naissance réel. Personnes
 * sans date connue reléguées en fin de groupe ; id en dernier recours pour
 * un ordre stable et déterministe.
 */
function compareSiblingOrder(a: FamilyTreeNode, b: FamilyTreeNode): number {
  if (a.generation !== b.generation) return a.generation - b.generation;
  const aDate = a.person.birthDate;
  const bDate = b.person.birthDate;
  if (aDate && bDate && aDate !== bDate) return aDate < bDate ? -1 : 1;
  if (aDate && !bDate) return -1;
  if (!aDate && bDate) return 1;
  return a.person.id - b.person.id;
}

/**
 * Ordonne un couple gauche→droite : l'homme à gauche, la femme à droite.
 * En cas d'ambiguïté (deux hommes, deux femmes, ou genre(s) inconnu(s)),
 * conserve l'ordre de rencontre (déjà trié par date de naissance puis id).
 */
function orderCoupleLeftToRight(a: FamilyTreeNode, b: FamilyTreeNode): [FamilyTreeNode, FamilyTreeNode] {
  const aMale = a.person.gender === "M";
  const bMale = b.person.gender === "M";
  if (aMale && !bMale) return [a, b];
  if (bMale && !aMale) return [b, a];
  return [a, b];
}

/**
 * Calcule les positions (x, y) des noeuds pour react-flow : une ligne par
 * génération (y = generation * hauteur). Au sein d'une génération, l'ordre
 * horizontal part de la génération de la racine (0) puis s'étend vers les
 * ascendants et descendants : chaque personne (ou couple) se positionne au
 * barycentre x de ses enfants/parents déjà placés dans la génération
 * adjacente déjà traitée, plutôt que par simple ordre d'id — ce qui évite
 * les croisements de lignes quand deux couples d'une même génération se
 * rattachent à des branches opposées (gauche/droite) de la génération
 * suivante.
 *
 * Les Union à deux partenaires reçoivent en plus un noeud "jonction"
 * invisible placé entre eux : les arêtes de Filiation vers un enfant
 * commun aux deux partenaires partent de ce point unique plutôt que
 * de chaque parent séparément, pour éviter les traits dupliqués.
 */
export function buildReactFlowGraph(
  tree: FamilyTree,
  layoutProfile: FamilyTreeLayoutProfile = "desktop",
): ReactFlowGraph {
  const { generationRowHeight, nodeColumnWidth, unionPartnerGap, personNodeHalfWidth } = LAYOUT[layoutProfile];
  const sortedByGeneration = [...tree.nodes].sort(compareSiblingOrder);

  const filiationEdges = tree.edges.filter((e) => e.type === "filiation");
  const unionEdges = tree.edges.filter((e) => e.type === "union");

  // Voisins par Filiation, pour ancrer chaque génération sur la position
  // déjà connue de la génération adjacente la plus proche de la racine.
  const childrenOfParent = new Map<number, number[]>();
  const parentsOfChild = new Map<number, number[]>();
  for (const f of filiationEdges) {
    if (!childrenOfParent.has(f.parentId)) childrenOfParent.set(f.parentId, []);
    childrenOfParent.get(f.parentId)!.push(f.childId);
    if (!parentsOfChild.has(f.childId)) parentsOfChild.set(f.childId, []);
    parentsOfChild.get(f.childId)!.push(f.parentId);
  }

  const byGeneration = new Map<number, typeof sortedByGeneration>();
  for (const n of sortedByGeneration) {
    if (!byGeneration.has(n.generation)) byGeneration.set(n.generation, []);
    byGeneration.get(n.generation)!.push(n);
  }

  // Ordre de traitement des générations : la génération 0 (racine) d'abord,
  // puis en s'éloignant — ascendants (-1, -2, ...) et descendants (1, 2, ...)
  // — pour que chaque génération puisse s'ancrer sur la précédente déjà placée.
  const generationKeys = [...byGeneration.keys()];
  const generationOrder = [
    0,
    ...generationKeys.filter((g) => g < 0).sort((a, b) => b - a),
    ...generationKeys.filter((g) => g > 0).sort((a, b) => a - b),
  ].filter((g) => byGeneration.has(g));

  const placedPersonIds = new Set<number>();
  const xByPersonId = new Map<number, number>();
  const largeUnionMemberIds = new Set<number>();
  const personNodes: ReactFlowGraphNode[] = [];

  const placeNode = (n: (typeof sortedByGeneration)[number], x: number) => {
    placedPersonIds.add(n.person.id);
    xByPersonId.set(n.person.id, x);
    const cardWidth = layoutProfile === "desktop" ? PERSON_NODE_WIDTH : 150;
    personNodes.push({
      id: String(n.person.id),
      type: "person",
      position: { x, y: n.generation * generationRowHeight },
      initialWidth: cardWidth,
      initialHeight: PERSON_NODE_HEIGHT,
      style: { width: cardWidth },
      data: {
        personId: n.person.id,
        label: `${n.person.firstName} ${n.person.lastName}`.trim(),
        birthName: n.person.birthName,
        isRoot: n.person.id === tree.rootId,
        generation: n.generation,
        gender: n.person.gender,
        birthDate: n.person.birthDate,
        deathDate: n.person.deathDate,
        layoutProfile,
      },
    });
  };

  type Unit = { members: (typeof sortedByGeneration) };

  /** Largeur occupée par une composante d'unions ; 0 pour une personne seule. */
  const widthOf = (unit: Unit) => (unit.members.length - 1) * unionPartnerGap;

  const placeUnit = (unit: Unit, x: number) => {
    unit.members.forEach((member, index) => placeNode(member, x + index * unionPartnerGap));
  };

  for (const generation of generationOrder) {
    const nodesInGeneration = byGeneration.get(generation)!;
    const byPersonId = new Map(nodesInGeneration.map((n) => [n.person.id, n]));

    // Regroupe en composantes d'unions. Pour deux unions partageant une
    // personne, celle-ci est placée entre ses partenaires afin que les deux
    // jonctions restent chacune dans un espace libre entre cartes.
    const units: Unit[] = [];
    const grouped = new Set<number>();
    for (const n of nodesInGeneration) {
      if (grouped.has(n.person.id)) continue;
      const componentIds = new Set<number>();
      const queue = [n.person.id];
      while (queue.length > 0) {
        const personId = queue.shift()!;
        if (componentIds.has(personId)) continue;
        componentIds.add(personId);
        for (const edge of unionEdges) {
          if (edge.personIds.length !== 2 || !edge.personIds.includes(personId)) continue;
          for (const partnerId of edge.personIds) {
            if (byPersonId.has(partnerId) && !componentIds.has(partnerId)) queue.push(partnerId);
          }
        }
      }
      componentIds.forEach((personId) => grouped.add(personId));
      let members = nodesInGeneration.filter((candidate) => componentIds.has(candidate.person.id));
      if (members.length === 2) {
        members = [...orderCoupleLeftToRight(members[0], members[1])];
      } else if (members.length === 3) {
        const degree = (personId: number) => unionEdges.filter(
          (edge) => edge.personIds.length === 2 && edge.personIds.includes(personId)
            && edge.personIds.every((id) => componentIds.has(id)),
        ).length;
        const center = members.find((member) => degree(member.person.id) === 2);
        if (center) {
          const endpoints = members.filter((member) => member !== center);
          members = [endpoints[0], center, endpoints[1]];
        }
      } else if (members.length >= 4) {
        members.forEach((member) => largeUnionMemberIds.add(member.person.id));
        const adjacency = new Map<number, Set<number>>();
        for (const member of members) adjacency.set(member.person.id, new Set());
        for (const edge of unionEdges) {
          if (edge.personIds.length !== 2) continue;
          const [a, b] = edge.personIds;
          if (a === undefined || b === undefined || a === b) continue;
          if (!componentIds.has(a) || !componentIds.has(b)) continue;
          adjacency.get(a)!.add(b);
          adjacency.get(b)!.add(a);
        }

        const hubs = members.filter((member) => (adjacency.get(member.person.id)?.size ?? 0) >= 3);
        const nonHubs = members.filter((member) => member !== hubs[0]);
        if (hubs.length === 1 && nonHubs.every((member) => (adjacency.get(member.person.id)?.size ?? 0) === 1)) {
          const hub = hubs[0]!;
          const partners = [...nonHubs].sort(compareSiblingOrder);
          const mid = Math.floor(partners.length / 2);
          members = [...partners.slice(0, mid), hub, ...partners.slice(mid)];
        } else {
          const ordered: typeof members = [];
          const visited = new Set<number>();
          const startCandidates = [...members].sort((a, b) => {
            const degA = adjacency.get(a.person.id)?.size ?? 0;
            const degB = adjacency.get(b.person.id)?.size ?? 0;
            const posA = degA > 0 ? 0 : 1;
            const posB = degB > 0 ? 0 : 1;
            if (posA !== posB) return posA - posB;
            if (degA !== degB) return degA - degB;
            return compareSiblingOrder(a, b);
          });
          const visit = (current: FamilyTreeNode) => {
            if (visited.has(current.person.id)) return;
            visited.add(current.person.id);
            ordered.push(current);
            const neighbors = [...(adjacency.get(current.person.id) ?? [])]
              .map((id) => byPersonId.get(id)!)
              .sort((a, b) => {
                const degDiff = (adjacency.get(a.person.id)?.size ?? 0) - (adjacency.get(b.person.id)?.size ?? 0);
                if (degDiff !== 0) return degDiff;
                return compareSiblingOrder(a, b);
              });
            for (const neighbor of neighbors) visit(neighbor);
          };
          for (const candidate of startCandidates) visit(candidate);
          members = ordered;
        }
      }
      units.push({ members });
    }

    if (generation === 0) {
      // Génération racine : pas d'ancrage possible (rien n'est encore placé),
      // simple empilement dans l'ordre id/adjacence d'union.
      let cursorX = 0;
      for (const unit of units) {
        placeUnit(unit, cursorX);
        cursorX += widthOf(unit) + nodeColumnWidth;
      }
      continue;
    }

    // Ancre chaque unité sur le barycentre x de ses voisins (enfants pour
    // les ascendants, parents pour les descendants) déjà positionnés.
    const neighborsOf = (personId: number) =>
      generation < 0 ? (childrenOfParent.get(personId) ?? []) : (parentsOfChild.get(personId) ?? []);

    const anchorOf = (unit: Unit): number | undefined => {
      const memberIds = unit.members.map((member) => member.person.id);
      const neighborXs = memberIds
        .flatMap(neighborsOf)
        .map((id) => xByPersonId.get(id))
        .filter((x): x is number => x !== undefined);
      if (neighborXs.length === 0) return undefined;
      return neighborXs.reduce((sum, x) => sum + x, 0) / neighborXs.length;
    };

    const withAnchor = units.map((unit, index) => ({ unit, index, anchor: anchorOf(unit) }));
    withAnchor.sort((a, b) => {
      const aAnchor = a.anchor ?? Number.POSITIVE_INFINITY;
      const bAnchor = b.anchor ?? Number.POSITIVE_INFINITY;
      if (aAnchor !== bAnchor) return aAnchor - bAnchor;
      return a.index - b.index; // ordre d'id d'origine, stable
    });

    // Regroupe les unités contiguës partageant le même ancrage (ex. une
    // fratrie entière rattachée aux mêmes parents) : le groupe entier doit
    // être centré sur cet ancrage, pas seulement sa première unité — sinon
    // toute la fratrie se retrouve décalée à droite du parent plutôt que
    // centrée sous lui.
    const clusters: { anchor: number | undefined; units: Unit[] }[] = [];
    for (const { unit, anchor } of withAnchor) {
      const last = clusters[clusters.length - 1];
      if (last && last.anchor !== undefined && anchor === last.anchor) {
        last.units.push(unit);
      } else {
        clusters.push({ anchor, units: [unit] });
      }
    }

    const clusterWidthOf = (cluster: (typeof clusters)[number]) =>
      cluster.units.reduce((sum, u) => sum + widthOf(u), 0) + (cluster.units.length - 1) * nodeColumnWidth;

    const placeSequence = (clustersToPlace: typeof clusters, startX: number) => {
      let x = startX;
      for (const cluster of clustersToPlace) {
        for (const unit of cluster.units) {
          placeUnit(unit, x);
          x += widthOf(unit) + nodeColumnWidth;
        }
      }
      return x;
    };

    // Le tri ci-dessus place les unités sans ancrage (aucun voisin encore
    // placé, ex. un parent sans enfant connu dans cette vue) en fin de
    // ligne — elles forment donc toujours un bloc de fin contigu. On les
    // exclut du calcul de centrage : sans ça, l'unité de fin, dépourvue de
    // position réelle, ne peut que "deviner" une valeur pour se chaîner à
    // la précédente, et cette valeur arbitraire vient ensuite contraindre
    // à tort — via la passe droite→gauche — la position du groupe ancré
    // juste avant elle, le tirant loin de son véritable centre.
    const anchoredClusters = clusters.filter((c) => c.anchor !== undefined);
    const trailingUnanchoredClusters = clusters.filter((c) => c.anchor === undefined);

    // Résout les chevauchements entre clusters ancrés voisins par une passe
    // gauche→droite (ne repousse qu'à droite) puis une passe droite→gauche
    // (ne repousse qu'à gauche), et moyenne les deux. Une seule passe
    // gauche→droite ferait porter tout le décalage nécessaire sur le
    // cluster de droite alors que celui de gauche resterait pile sur son
    // ancrage ; la moyenne des deux passes répartit le décalage de part et
    // d'autre du point médian, pour un rendu plus symétrique/compact.
    const leftPass: number[] = [];
    {
      let prevEnd = Number.NEGATIVE_INFINITY;
      for (const cluster of anchoredClusters) {
        const width = clusterWidthOf(cluster);
        const ideal = cluster.anchor! - width / 2;
        const start = Number.isFinite(prevEnd) ? Math.max(ideal, prevEnd + nodeColumnWidth) : ideal;
        leftPass.push(start);
        prevEnd = start + width;
      }
    }

    const rightPass: number[] = new Array(anchoredClusters.length);
    {
      let nextStart = Number.POSITIVE_INFINITY;
      for (let i = anchoredClusters.length - 1; i >= 0; i--) {
        const cluster = anchoredClusters[i];
        const width = clusterWidthOf(cluster);
        const ideal = cluster.anchor! - width / 2;
        const start = Number.isFinite(nextStart) ? Math.min(ideal, nextStart - nodeColumnWidth - width) : ideal;
        rightPass[i] = start;
        nextStart = start;
      }
    }

    // Moyenne des deux passes, puis correction gauche→droite finale (filet
    // de sécurité au cas où moyenner réintroduirait un léger chevauchement).
    let prevEnd = Number.NEGATIVE_INFINITY;
    anchoredClusters.forEach((cluster, i) => {
      const averaged = (leftPass[i] + rightPass[i]) / 2;
      const start = Number.isFinite(prevEnd) ? Math.max(averaged, prevEnd + nodeColumnWidth) : averaged;
      prevEnd = start + clusterWidthOf(cluster);

      let x = start;
      for (const unit of cluster.units) {
        placeUnit(unit, x);
        x += widthOf(unit) + nodeColumnWidth;
      }
    });

    // Les unités sans ancrage viennent enfin s'enchaîner après le dernier
    // groupe ancré (ou depuis 0 si la génération n'en a aucun).
    placeSequence(trailingUnanchoredClusters, Number.isFinite(prevEnd) ? prevEnd + nodeColumnWidth : 0);
  }

  const positionByPersonId = new Map(personNodes.map((n) => [n.id, n.position]));
  const expandedCards = personNodes
    .filter((node): node is PersonFlowNode => node.type === "person")
    .map((node) => ({
      personId: Number(node.id),
      left: node.position.x - LINK_OBSTACLE_MARGIN,
      right: node.position.x + (layoutProfile === "desktop" ? PERSON_NODE_WIDTH : 150) + LINK_OBSTACLE_MARGIN,
      top: node.position.y - LINK_OBSTACLE_MARGIN,
      bottom: node.position.y + PERSON_NODE_HEIGHT + LINK_OBSTACLE_MARGIN,
    }));

  const crossesCard = (segment: OrthogonalSegment, card: (typeof expandedCards)[number]) => {
    if (segment.x1 === segment.x2) {
      return segment.x1 > card.left && segment.x1 < card.right
        && Math.max(segment.y1, segment.y2) > card.top && Math.min(segment.y1, segment.y2) < card.bottom;
    }
    return segment.y1 > card.top && segment.y1 < card.bottom
      && Math.max(segment.x1, segment.x2) > card.left && Math.min(segment.x1, segment.x2) < card.right;
  };

  /** Route un stem et des branches sur un bus unique. En cas de carte
   * intermédiaire, choisit le canal vertical libre le plus proche ; le tri
   * x croissant fournit le tie-break gauche contractuel. */
  const routeFiliation = (
    sourceX: number,
    sourceY: number,
    targets: RoutedFiliationTarget[],
    endpointIds: Set<number>,
  ): { bus: OrthogonalSegment; segments: OrthogonalSegment[] } => {
    const targetIds = new Set(targets.map((target) => target.personId));
    // Les cartes source sont traversées uniquement au départ de leur ancre.
    // Les autres cibles restent des obstacles afin qu'une branche de fratrie
    // ne puisse jamais couper la carte d'un autre enfant.
    const allValidObstacles = expandedCards.filter((card) => !endpointIds.has(card.personId) || targetIds.has(card.personId));
    const padX = 2 * (PERSON_NODE_WIDTH + SIBLING_PITCH);
    const padY = PERSON_NODE_HEIGHT + LINK_OBSTACLE_MARGIN;
    const windowMinX = Math.min(sourceX, ...targets.map((target) => target.x)) - padX;
    const windowMaxX = Math.max(sourceX, ...targets.map((target) => target.x)) + padX;
    const windowMinY = Math.min(sourceY, ...targets.map((target) => target.y)) - padY;
    const windowMaxY = Math.max(sourceY, ...targets.map((target) => target.y)) + padY;
    const localObstacles = allValidObstacles.filter(
      (card) => card.right >= windowMinX && card.left <= windowMaxX
        && card.bottom >= windowMinY && card.top <= windowMaxY,
    );

    const downward = targets[0].y >= sourceY;
    const defaultBusY = (sourceY + targets[0].y) / 2;

    const attemptWithObstacles = (
      obstacles: typeof allValidObstacles,
      allowFallback: boolean,
    ): { bus: OrthogonalSegment; segments: OrthogonalSegment[]; isPerfect: boolean } | undefined => {
      const blockingEdges = obstacles
        .filter((card) => downward ? card.top > sourceY && card.top < targets[0].y : card.bottom < sourceY && card.bottom > targets[0].y)
        .map((card) => downward ? card.top : card.bottom);
      const nearestEdge = downward ? Math.min(...blockingEdges) : Math.max(...blockingEdges);
      const preferredBusY = blockingEdges.length > 0 ? (sourceY + nearestEdge) / 2 : defaultBusY;
      const isBetweenRows = (y: number) => downward
        ? y >= sourceY && y <= targets[0].y
        : y <= sourceY && y >= targets[0].y;
      const busYCandidates = [...new Set([
        preferredBusY,
        defaultBusY,
        ...obstacles.flatMap((card) => [card.top, card.bottom]),
      ].filter(isBetweenRows))]
        .sort((a, b) => Math.abs(a - preferredBusY) - Math.abs(b - preferredBusY) || a - b);

      const pathIsFree = (target: RoutedFiliationTarget, segments: OrthogonalSegment[]) => segments.every((segment, index) =>
        obstacles.every((card) => {
          const ownFinalIngress = card.personId === target.personId && index === segments.length - 1;
          return ownFinalIngress || !crossesCard(segment, card);
        }));

      const buildRoute = (busY: number, fallback: boolean) => {
        const pathToTarget = (target: RoutedFiliationTarget, routeX: number): OrthogonalSegment[] => {
          const approachY = target.y >= sourceY
            ? target.y - LINK_OBSTACLE_MARGIN
            : target.y + PERSON_NODE_HEIGHT + LINK_OBSTACLE_MARGIN;
          return [
            { x1: routeX, y1: busY, x2: routeX, y2: approachY, kind: "branch" },
            ...(routeX === target.x ? [] : [{ x1: routeX, y1: approachY, x2: target.x, y2: approachY, kind: "branch" as const }]),
            { x1: target.x, y1: approachY, x2: target.x, y2: target.y, kind: "branch" },
          ];
        };
        const routeXs = targets.map((target) => {
          const candidates = [...new Set([
            target.x,
            sourceX,
            ...targets.map((candidate) => candidate.x),
            ...obstacles.flatMap((card) => [card.left, card.right]),
          ])].sort((a, b) => Math.abs(a - target.x) - Math.abs(b - target.x) || a - b);
          return candidates.find((candidate) => pathIsFree(target, pathToTarget(target, candidate)));
        });
        if (!fallback && routeXs.some((routeX) => routeX === undefined)) return undefined;
        const resolvedRouteXs = routeXs.map((routeX, index) => routeX ?? targets[index].x);
        const bus: OrthogonalSegment = {
          x1: Math.min(sourceX, ...resolvedRouteXs), y1: busY,
          x2: Math.max(sourceX, ...resolvedRouteXs), y2: busY,
          kind: "bus",
        };
        const routedStem: OrthogonalSegment = { x1: sourceX, y1: sourceY, x2: sourceX, y2: busY, kind: "stem" };
        const segments: OrthogonalSegment[] = [
          routedStem,
          bus,
          ...targets.flatMap((target, index) => pathToTarget(target, resolvedRouteXs[index])),
        ];
        const trunkIsFree = [routedStem, bus].every((segment) =>
          obstacles.every((card) => !crossesCard(segment, card)));
        return { bus, segments, isPerfect: trunkIsFree && routeXs.every((routeX) => routeX !== undefined) };
      };

      for (const busY of busYCandidates) {
        const route = buildRoute(busY, false);
        if (route?.isPerfect) return route;
      }

      if (!allowFallback) return undefined;
      return buildRoute(preferredBusY, true)!;
    };

    const fitsLocalWindow = (segments: OrthogonalSegment[]) => segments.every(
      (segment) => Math.min(segment.x1, segment.x2) >= windowMinX
        && Math.max(segment.x1, segment.x2) <= windowMaxX
        && Math.min(segment.y1, segment.y2) >= windowMinY
        && Math.max(segment.y1, segment.y2) <= windowMaxY,
    );

    const localRoute = attemptWithObstacles(localObstacles, false);
    if (localRoute && fitsLocalWindow(localRoute.segments)) {
      return { bus: localRoute.bus, segments: localRoute.segments };
    }

    // Repli sur l'ensemble des obstacles si aucun canal parfait n'existe dans la fenêtre locale.
    const fullRoute = attemptWithObstacles(allValidObstacles, true)!;
    return { bus: fullRoute.bus, segments: fullRoute.segments };
  };

  /** Ensemble des parents connus (via Filiation) de chaque enfant. */
  const parentIdsByChild = new Map<number, Set<number>>();
  for (const f of filiationEdges) {
    // Les filiations vers un parent absent de la vue sont des données
    // partielles : elles ne doivent pas empêcher une union visible exacte.
    if (!positionByPersonId.has(String(f.parentId))) continue;
    if (!parentIdsByChild.has(f.childId)) parentIdsByChild.set(f.childId, new Set());
    parentIdsByChild.get(f.childId)!.add(f.parentId);
  }

  const unionJunctionNodes: ReactFlowGraphNode[] = [];
  const occupiedJunctions: Array<{ xCenter: number; y: number }> = [];
  const edges: ReactFlowGraphEdge[] = [];
  const consumedFiliationIds = new Set<number>();
  const cardWidth = layoutProfile === "desktop" ? PERSON_NODE_WIDTH : 150;

  for (const union of unionEdges) {
    const [partnerA, partnerB] = union.personIds;
    const posA = partnerA !== undefined ? positionByPersonId.get(String(partnerA)) : undefined;
    const posB = partnerB !== undefined ? positionByPersonId.get(String(partnerB)) : undefined;

    if (union.personIds.length !== 2 || !posA || !posB) {
      // Union à un seul partenaire visible (ou cas inhabituel >2) :
      // pas de point de jonction pertinent, on ignore cette union.
      continue;
    }

    const baseJunctionY = posA.y + PERSON_HANDLE_Y_OFFSET - JUNCTION_HALF_SIZE;
    let junctionCenterX = (posA.x + posB.x) / 2 + personNodeHalfWidth;
    let junctionY = baseJunctionY;

    if (
      largeUnionMemberIds.has(partnerA)
      && largeUnionMemberIds.has(partnerB)
      && Math.abs(posA.x - posB.x) > unionPartnerGap
    ) {
      const minX = Math.min(posA.x, posB.x);
      const maxX = Math.max(posA.x, posB.x);
      const gapCenters: number[] = [];
      for (let x = minX; x < maxX; x += unionPartnerGap) {
        gapCenters.push(x + (cardWidth + unionPartnerGap) / 2);
      }
      const isFree = (xCenter: number, y: number) => occupiedJunctions.every(
        (existing) => Math.abs(existing.xCenter - xCenter) >= 10 || Math.abs(existing.y - y) >= 10,
      );
      const freeAtBase = gapCenters.find((xCenter) => isFree(xCenter, baseJunctionY));
      if (freeAtBase !== undefined) {
        junctionCenterX = freeAtBase;
      } else {
        let placed = false;
        for (let level = 0; !placed; level += 1) {
          const candidateY = posA.y - 16 - level * 12;
          const freeAbove = gapCenters.find((xCenter) => isFree(xCenter, candidateY));
          if (freeAbove !== undefined) {
            junctionCenterX = freeAbove;
            junctionY = candidateY;
            placed = true;
          }
        }
      }
    }

    occupiedJunctions.push({ xCenter: junctionCenterX, y: junctionY });

    const junctionId = `union-${union.unionId}`;
    unionJunctionNodes.push({
      id: junctionId,
      type: "unionJunction",
      position: {
        x: junctionCenterX - JUNCTION_HALF_SIZE,
        // Même partenaires nécessairement à la même génération (donc même y) :
        // aligné sur l'offset fixe des handles latéraux pour un lien horizontal
        // (ou décalé dans un intervalle libre / au-dessus pour les multi-unions >= 4).
        y: junctionY,
      },
      data: { unionId: union.unionId },
    });

    // Chaque partenaire sort du côté qui fait face à l'autre (celui de
    // gauche par sa droite, celui de droite par sa gauche), plutôt que
    // du bas de sa carte, pour un lien d'union direct et lisible.
    const [leftPartner, rightPartner] = posA.x <= posB.x ? [partnerA, partnerB] : [partnerB, partnerA];

    edges.push(
      {
        id: `${junctionId}-link-${leftPartner}`,
        source: String(leftPartner),
        sourceHandle: "right",
        target: junctionId,
        targetHandle: "target-left",
        type: "straight",
        style: UNION_LINK_STYLE,
      },
      {
        id: `${junctionId}-link-${rightPartner}`,
        source: String(rightPartner),
        sourceHandle: "left",
        target: junctionId,
        targetHandle: "target-right",
        type: "straight",
        style: UNION_LINK_STYLE,
      },
    );

    const partnerSet = new Set(union.personIds);
    const children: { childId: number; roles: string[] }[] = [];
    for (const [childId, parentIds] of parentIdsByChild) {
      const isExactMatch = parentIds.size === partnerSet.size && [...parentIds].every((id) => partnerSet.has(id));
      if (!isExactMatch) continue;

      const matchingFiliations = filiationEdges.filter(
        (f) => f.childId === childId && partnerSet.has(f.parentId),
      );
      children.push({ childId, roles: [...new Set(matchingFiliations.map((f) => f.role))] });

      for (const f of matchingFiliations) consumedFiliationIds.add(f.filiationId);
    }

    if (children.length > 0) {
      const sourceX = junctionCenterX;
      const sourceY = junctionY + JUNCTION_HALF_SIZE * 2;
      const targetPoints = children
        .map(({ childId, roles }) => {
          const position = positionByPersonId.get(String(childId))!;
          return { personId: childId, x: position.x + personNodeHalfWidth, y: position.y, roles };
        })
        .sort((a, b) => a.x - b.x || a.personId - b.personId);
      const { bus, segments } = routeFiliation(sourceX, sourceY, targetPoints, new Set([...union.personIds, ...targetPoints.map((target) => target.personId)]));
      edges.push({
        id: `${junctionId}-children`,
        source: junctionId,
        sourceHandle: "bottom",
        target: String(targetPoints[0].personId),
        targetHandle: "top",
        type: "filiation",
        data: { segments, bus, targets: targetPoints } satisfies RoutedFiliationEdgeData,
      });
    }
  }

  // Filiations non absorbées par un point de jonction (parent unique
  // connu, ou parents ne partageant pas d'Union commune) : arête directe.
  const remainingByParent = new Map<number, typeof filiationEdges>();
  for (const filiation of filiationEdges) {
    if (consumedFiliationIds.has(filiation.filiationId)) continue;
    const siblings = remainingByParent.get(filiation.parentId) ?? [];
    siblings.push(filiation);
    remainingByParent.set(filiation.parentId, siblings);
  }
  for (const [parentId, filiations] of remainingByParent) {
    const sourcePosition = positionByPersonId.get(String(parentId));
    if (!sourcePosition) continue;
    const sourceX = sourcePosition.x + personNodeHalfWidth;
    const sourceY = sourcePosition.y + PERSON_NODE_HEIGHT;
    const targetByChild = filiations
      .reduce<Map<number, RoutedFiliationTarget>>((targets, filiation) => {
        const position = positionByPersonId.get(String(filiation.childId));
        if (position) {
          const current = targets.get(filiation.childId);
          if (current) {
            if (!current.roles.includes(filiation.role)) current.roles.push(filiation.role);
          } else {
            targets.set(filiation.childId, { personId: filiation.childId, x: position.x + personNodeHalfWidth, y: position.y, roles: [filiation.role] });
          }
        }
        return targets;
      }, new Map());
    const targetPoints = [...targetByChild.values()].sort((a, b) => a.x - b.x || a.personId - b.personId);
    if (targetPoints.length === 0) continue;
    const { bus, segments } = routeFiliation(sourceX, sourceY, targetPoints, new Set([parentId, ...targetPoints.map((target) => target.personId)]));
    edges.push({
      id: `parent-${parentId}-children`,
      source: String(parentId),
      sourceHandle: "bottom",
      target: String(targetPoints[0].personId),
      targetHandle: "top",
      type: "filiation",
      data: { segments, bus, targets: targetPoints } satisfies RoutedFiliationEdgeData,
    });
  }

  return { nodes: [...personNodes, ...unionJunctionNodes], edges };
}

export type RelativeRelationKind =
  | "focus"
  | "spouse"
  | "sibling"
  | "inlaw-sibling"
  | "peer"
  | "parent"
  | "step-parent"
  | "child"
  | "step-child"
  | "child-in-law"
  | "ancestor"
  | "descendant";

export interface HierarchyRow {
  personId: number;
  label: string;
  birthName: string | null;
  generation: number;
  isRoot: boolean;
  birthDate: string | null;
  deathDate: string | null;
  gender: string | null;
  /** Nombre de niveaux d'indentation (0 pour la racine). */
  depth: number;
  relationKind: RelativeRelationKind;
  relationBadge: string | null;
}

function buildRelationClassifier(tree: FamilyTree) {
  const rootId = tree.rootId;
  const directParentRoles = new Map<number, Set<string>>();
  const directChildRoles = new Map<number, Set<string>>();
  const parentsOf = new Map<number, Set<number>>();
  const childrenOf = new Map<number, Set<number>>();
  const partnersOf = new Map<number, Set<number>>();

  for (const edge of tree.edges) {
    if (edge.type === "filiation") {
      const pSet = parentsOf.get(edge.childId) ?? new Set<number>();
      pSet.add(edge.parentId);
      parentsOf.set(edge.childId, pSet);

      const cSet = childrenOf.get(edge.parentId) ?? new Set<number>();
      cSet.add(edge.childId);
      childrenOf.set(edge.parentId, cSet);

      if (edge.childId === rootId) {
        const roles = directParentRoles.get(edge.parentId) ?? new Set<string>();
        roles.add(edge.role);
        directParentRoles.set(edge.parentId, roles);
      }
      if (edge.parentId === rootId) {
        const roles = directChildRoles.get(edge.childId) ?? new Set<string>();
        roles.add(edge.role);
        directChildRoles.set(edge.childId, roles);
      }
    } else {
      for (const a of edge.personIds) {
        const set = partnersOf.get(a) ?? new Set<number>();
        for (const b of edge.personIds) {
          if (b !== a) set.add(b);
        }
        partnersOf.set(a, set);
      }
    }
  }

  const rootPartnerIds = partnersOf.get(rootId) ?? new Set<number>();
  const siblingIds = new Set<number>();
  for (const parentId of directParentRoles.keys()) {
    for (const childId of childrenOf.get(parentId) ?? []) {
      if (childId !== rootId) siblingIds.add(childId);
    }
  }

  const siblingPartnerIds = new Set<number>();
  for (const siblingId of siblingIds) {
    for (const partnerId of partnersOf.get(siblingId) ?? []) {
      siblingPartnerIds.add(partnerId);
    }
  }

  const parentPartnerIds = new Set<number>();
  for (const parentId of directParentRoles.keys()) {
    for (const partnerId of partnersOf.get(parentId) ?? []) {
      parentPartnerIds.add(partnerId);
    }
  }

  const spouseParentIds = new Set<number>();
  const spouseChildIds = new Set<number>();
  for (const partnerId of rootPartnerIds) {
    for (const parentId of parentsOf.get(partnerId) ?? []) spouseParentIds.add(parentId);
    for (const childId of childrenOf.get(partnerId) ?? []) spouseChildIds.add(childId);
  }

  const childPartnerIds = new Set<number>();
  for (const childId of directChildRoles.keys()) {
    for (const partnerId of partnersOf.get(childId) ?? []) childPartnerIds.add(partnerId);
  }

  return (personId: number, generation: number): { relationKind: RelativeRelationKind; relationBadge: string | null } => {
    if (personId === rootId) return { relationKind: "focus", relationBadge: "FOCUS" };
    if (generation === 0) {
      if (rootPartnerIds.has(personId)) return { relationKind: "spouse", relationBadge: "Conjoint·e" };
      if (siblingIds.has(personId)) return { relationKind: "sibling", relationBadge: "Frère / Sœur" };
      if (siblingPartnerIds.has(personId)) return { relationKind: "inlaw-sibling", relationBadge: "Beau-frère / Belle-sœur" };
      return { relationKind: "peer", relationBadge: "Proche" };
    }
    if (generation === -1) {
      const roles = directParentRoles.get(personId);
      if (roles && (roles.has("biologique") || roles.has("adopte"))) {
        return { relationKind: "parent", relationBadge: "Parent" };
      }
      if ((roles && roles.size > 0) || parentPartnerIds.has(personId) || spouseParentIds.has(personId)) {
        return { relationKind: "step-parent", relationBadge: "Beau-parent" };
      }
      return { relationKind: "parent", relationBadge: "Parent" };
    }
    if (generation === 1) {
      const roles = directChildRoles.get(personId);
      if (roles && (roles.has("biologique") || roles.has("adopte"))) {
        return { relationKind: "child", relationBadge: "Enfant" };
      }
      if ((roles && roles.size > 0) || spouseChildIds.has(personId)) {
        return { relationKind: "step-child", relationBadge: "Bel-enfant" };
      }
      if (childPartnerIds.has(personId)) {
        return { relationKind: "child-in-law", relationBadge: "Gendre / Belle-fille" };
      }
      return { relationKind: "child", relationBadge: "Enfant" };
    }
    if (generation <= -2) return { relationKind: "ancestor", relationBadge: null };
    return { relationKind: "descendant", relationBadge: null };
  };
}

/**
 * Construit une liste plate triée par génération (ascendants d'abord,
 * puis racine, puis descendants), avec qualification relationnelle vis-à-vis
 * de la personne racine — utilisée par la vue mobile / liste accessible.
 */
export function buildHierarchyRows(tree: FamilyTree): HierarchyRow[] {
  const classify = buildRelationClassifier(tree);
  return [...tree.nodes]
    .sort(compareSiblingOrder)
    .map((n) => {
      const { relationKind, relationBadge } = classify(n.person.id, n.generation);
      return {
        personId: n.person.id,
        label: personLabel(tree, n.person.id),
        birthName: n.person.birthName,
        generation: n.generation,
        isRoot: n.person.id === tree.rootId,
        birthDate: n.person.birthDate,
        deathDate: n.person.deathDate,
        gender: n.person.gender,
        depth: Math.abs(n.generation),
        relationKind,
        relationBadge,
      };
    });
}
