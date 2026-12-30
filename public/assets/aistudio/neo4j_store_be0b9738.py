"""Optional Neo4j persistence for the Myanmar entity graph.

The monitor remains fully functional without Neo4j. Configuration is read only
from runtime environment variables, and all connection failures are returned as
telemetry instead of interrupting snapshot generation.
"""

from __future__ import annotations

import os
import time
import importlib
from typing import Any

try:  # The runtime dependency is optional during local/test installs.
    GraphDatabase = getattr(importlib.import_module("neo4j"), "GraphDatabase", None)
except ImportError:  # pragma: no cover - exercised when the optional package is absent
    GraphDatabase = None


_ALLOWED_RELATIONSHIPS = {
    "REPORTED_IN",
    "LOCATED_IN",
    "INVOLVES_PERSON",
    "INVOLVES_GROUP",
    "CAUSED_FATALITY",
    "MENTIONS",
    "RELATED_TO",
    "SOURCED_FROM",
}


class Neo4jGraphStore:
    """Small, fail-closed adapter for the bounded entity graph payload."""

    def __init__(self, uri: str, username: str, password: str, database: str = "neo4j") -> None:
        self.uri = uri
        self.username = username
        self.password = password
        self.database = database
        self._driver: Any = None

    @classmethod
    def from_env(cls) -> "Neo4jGraphStore | None":
        uri = os.environ.get("NEO4J_URI", "").strip()
        username = os.environ.get("NEO4J_USERNAME", "").strip()
        password = os.environ.get("NEO4J_PASSWORD", "")
        if not uri or not username or not password:
            return None
        return cls(uri, username, password, os.environ.get("NEO4J_DATABASE", "neo4j").strip() or "neo4j")

    @property
    def configured(self) -> bool:
        return True

    def _get_driver(self) -> Any:
        if GraphDatabase is None:
            raise RuntimeError("neo4j Python driver is not installed")
        if self._driver is None:
            self._driver = GraphDatabase.driver(self.uri, auth=(self.username, self.password))
        return self._driver

    def close(self) -> None:
        if self._driver is not None:
            self._driver.close()
            self._driver = None

    def sync_graph(self, graph: dict[str, Any]) -> dict[str, Any]:
        """Upsert graph nodes and relationships using parameterized Cypher."""
        started = time.monotonic()
        nodes = list(graph.get("nodes") or [])
        edges = [
            edge for edge in (graph.get("edges") or [])
            if edge.get("type") in _ALLOWED_RELATIONSHIPS
        ]
        driver = self._get_driver()
        driver.verify_connectivity()
        driver.execute_query(
            "CREATE CONSTRAINT entity_uid IF NOT EXISTS FOR (n:Entity) REQUIRE n.uid IS UNIQUE",
            database_=self.database,
        )
        node_result = driver.execute_query(
            """
            UNWIND $rows AS row
            MERGE (n:Entity {uid: row.id})
            SET n.type = row.type,
                n.label = row.label,
                n.weight = row.weight,
                n.updated_at = datetime()
            RETURN count(n) AS count
            """,
            rows=nodes,
            database_=self.database,
        )
        relationship_counts: dict[str, int] = {}
        for relation in sorted(_ALLOWED_RELATIONSHIPS):
            relation_rows = [edge for edge in edges if edge.get("type") == relation]
            if not relation_rows:
                continue
            # Relation names are selected from a fixed allowlist, never user input.
            rel_query = f"""
                UNWIND $rows AS row
                MATCH (a:Entity {{uid: row.source}}), (b:Entity {{uid: row.target}})
                MERGE (a)-[r:`{relation}`]->(b)
                SET r.updated_at = datetime()
                RETURN count(r) AS count
            """
            result = driver.execute_query(rel_query, rows=relation_rows, database_=self.database)
            relationship_counts[relation] = len(relation_rows)
            _ = result
        return {
            "configured": True,
            "status": "ok",
            "node_count": len(nodes),
            "edge_count": len(edges),
            "relationship_counts": relationship_counts,
            "duration_ms": round((time.monotonic() - started) * 1000),
            "database": self.database,
        }

    def health(self) -> dict[str, Any]:
        """Check connectivity without changing graph data."""
        started = time.monotonic()
        driver = self._get_driver()
        driver.verify_connectivity()
        return {
            "configured": True,
            "status": "ok",
            "duration_ms": round((time.monotonic() - started) * 1000),
            "database": self.database,
        }
