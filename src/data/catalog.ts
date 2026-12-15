/* 星表与虫洞的加载口。JSON 是数据源，这里只做类型收口，
   界面与算法都从这里拿数据，不各自 import JSON。 */

import type { Star } from "../core/coords.ts";
import type { Wormhole } from "../core/router.ts";
import starsJson from "./stars.json" with { type: "json" };
import wormholesJson from "./wormholes.json" with { type: "json" };
import { sanitizeWormholes } from "./wormholes.ts";

export const STARS: Star[] = starsJson as Star[];

/** 坏条目在这里就被丢掉，运行期拿到的每条虫洞都保证字段合法。 */
export const WORMHOLES: Wormhole[] = sanitizeWormholes(wormholesJson);
