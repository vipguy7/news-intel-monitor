# Neo4j integration notes

## Official references

- Neo4j Python Driver Manual: https://neo4j.com/docs/python-manual/current/
- Neo4j query plans and tuning: https://neo4j.com/docs/cypher-manual/current/planning-and-tuning/

## Implementation decisions

- The official `neo4j` Python driver is an optional runtime dependency in `requirements-runtime.txt`.
- Runtime configuration uses `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, and optional `NEO4J_DATABASE`.
- If configuration is absent, the dashboard remains database-free and reports a disabled Neo4j graph source.
- If configuration is present but connectivity or synchronization fails, the snapshot continues and exposes degraded/error telemetry.
- Graph synchronization uses `verify_connectivity()`, a uniqueness constraint on `Entity.uid`, parameterized `UNWIND` node upserts, and allowlisted relationship-type upserts.
- Query performance must be measured against a live Community Edition or Aura instance with Neo4j execution plans (`PROFILE`/`EXPLAIN`); current local benchmarks measure only the in-process graph builder and HTTP export path.
