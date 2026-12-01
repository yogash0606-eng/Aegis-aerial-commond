"""Constraint-aware emergency resource allocation optimizer package."""

from .optimizer import UnitAssignment, optimize_unit_dispatch

__all__ = ["UnitAssignment", "optimize_unit_dispatch"]
