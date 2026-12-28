"""Synthetic custodian evidence shared by the registry, serving and rollback tests."""
from vmm.blindeval import BlindEvaluation

CUSTODIAN = {"uid": "uid_custodian", "role": "custodian"}


def accepted_report(registry, model):
    """Grade the exact pin against a synthetic baseline before custodian unblinding."""
    token = registry.pin(CUSTODIAN, model["id"], model["version"])["pinToken"]
    evaluation = BlindEvaluation("synthetic-registry")
    prediction = {"action": "review", "confidence": 1.0, "abstained": False,
                  "allowedActions": ["review"], "latencyMs": 1, "costUsd": 0.0}
    candidates = {token: prediction, "policy-teacher": prediction}
    blinded = evaluation.blind_candidates(CUSTODIAN, candidates)["blindedIds"]
    evaluation.model_blinded_id = blinded[0]  # the hexadecimal pin precedes policy-teacher
    truth = {case: {"expectedAction": "review", "slice": {"subject": "math"}} for case in ["a", "b"]}
    evaluation.seal_cases(CUSTODIAN, list(truth))
    for candidate in blinded:
        for case in truth:
            evaluation.record_prediction(candidate, case, prediction)
    report = evaluation.grade_and_report(CUSTODIAN, truth)
    report["unblinded"] = evaluation.unblind(CUSTODIAN)
    return report
