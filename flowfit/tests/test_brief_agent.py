import importlib
from pathlib import Path

import pytest


@pytest.fixture
def brief(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    return importlib.import_module("brief_agent")


def test_incomplete_brief_asks_instead_of_defaulting(brief):
    plan = brief.resolve({"goal": "Review áo", "skill_id": "review"}, autonomous=False)
    assert not plan["ready"]
    assert set(plan["missing"]) >= {"total_seconds", "aspect", "dialogue"}


def test_complete_brief_does_not_ask_again(brief):
    plan = brief.resolve({"goal": "Review áo", "skill_id": "review", "total_seconds": 30,
                          "aspect": "9:16", "dialogue": "vi"}, autonomous=False)
    assert plan["ready"]
    assert plan["settings"]["scenes"] * plan["settings"]["duration"] == 30


def test_delegation_defaults_are_visible(brief):
    plan = brief.resolve({"goal": "Bán áo", "skill_id": "sale"}, autonomous=True)
    assert plan["ready"]
    assert plan["assumptions"]
    assert plan["brief"]["total_seconds"] == 16


def test_delegation_keeps_explicit_preferences(brief):
    plan = brief.resolve({"goal": "Giới thiệu sách", "skill_id": "study", "total_seconds": 30,
                          "aspect": "16:9", "dialogue": "none"}, autonomous=True)
    assert plan["brief"]["aspect"] == "16:9"
    assert plan["brief"]["dialogue"] == "none"
    assert plan["settings"]["scenes"] * plan["settings"]["duration"] == 30


def test_explicit_negative_delegation_is_not_permission(brief):
    assert brief.delegated("Toàn quyền bạn quyết định")
    assert brief.delegated("AI tự quyết hết nhé")
    assert not brief.delegated("Không giao toàn quyền, hỏi tôi trước")
    assert brief.delegated("Không thoại, toàn quyền bạn quyết định")
    assert brief.autonomy_after("Không thoại", True)
    assert not brief.autonomy_after("Đừng để AI tự quyết nữa", True)


def test_unsupported_duration_stays_a_question(brief):
    plan = brief.resolve({"goal": "Bài học", "skill_id": "study", "total_seconds": 120,
                          "aspect": "16:9", "dialogue": "vi"}, autonomous=True)
    assert not plan["ready"]
    assert "total_seconds" in plan["missing"]


def test_square_video_not_silently_mapped_to_portrait(brief):
    plan = brief.resolve({"goal": "Bán áo", "skill_id": "sale", "total_seconds": 16,
                          "aspect": "1:1", "dialogue": "none"}, autonomous=True)
    assert not plan["ready"]
    assert "aspect" in plan["missing"]


def test_unknown_skill_cannot_be_started(brief):
    assert not brief.resolve({"goal": "Video", "skill_id": "imaginary"}, autonomous=True)["ready"]


def test_study_still_needs_a_topic_when_delegated(brief):
    plan = brief.resolve({"skill_id": "study"}, autonomous=True)
    assert not plan["ready"] and "goal" in plan["missing"]


def test_actual_duration_is_disclosed_and_exact_request_is_not_rounded(brief):
    b = {"goal": "Review", "skill_id": "review", "total_seconds": 17, "aspect": "9:16", "dialogue": "none"}
    plan = brief.resolve(b, autonomous=False)
    assert plan["settings"]["actual_seconds"] == 18
    assert {"field": "actual_seconds", "value": 18} in plan["assumptions"]
    assert not brief.resolve({**b, "exact_duration": True}, autonomous=False)["ready"]


@pytest.mark.asyncio
async def test_assistant_questions_are_not_evidence(brief, monkeypatch):
    from unittest.mock import AsyncMock
    monkeypatch.setattr(brief.AI, "ask_json", AsyncMock(return_value={
        "brief": {"goal": "Review áo", "skill_id": "review", "total_seconds": 30, "aspect": "9:16", "dialogue": "vi"},
        "evidence": {"total_seconds": "30 giây", "aspect": "9:16", "dialogue": "tiếng Việt"}}))
    result = await brief.interpret([{"role": "user", "text": "Review áo"},
                                   {"role": "assistant", "text": "30 giây, 9:16, tiếng Việt?"}], {}, {})
    assert "total_seconds" not in result and "aspect" not in result and "dialogue" not in result


def test_per_scene_duration_does_not_override_total(brief):
    out = brief.explicit("Review video 30 giây, cảnh đầu 6 giây, khung 9:16, không thoại")
    assert out["total_seconds"] == 30


def test_multiple_or_negated_topics_are_left_to_semantic_interpretation(brief):
    assert "skill_id" not in brief.explicit("Không review, làm sale")


def test_per_scene_only_duration_is_not_a_total(brief):
    assert "total_seconds" not in brief.explicit("Mỗi cảnh 6 giây")


def test_qc_requires_real_booleans_and_a_valid_score(brief):
    assert brief.AI.validate_qc({"score": 9, "face_stable": True}, ("face_stable",)) == []
    assert brief.AI.validate_qc({"score": 9, "face_stable": "false"}, ("face_stable",))
    assert brief.AI.validate_qc({"score": float("nan")}, ("face_stable",))
