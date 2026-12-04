import { PRODUCTION_SPARK_ORIGIN, SPARK_ORIGIN_GLOBAL } from '../src/spark-origin.ts';

Object.assign(globalThis, { [SPARK_ORIGIN_GLOBAL]: PRODUCTION_SPARK_ORIGIN });
