#!/usr/bin/env python3
"""verify_mvp.py for grad_school_vs_job_checker (BL-059). Runs pure logic of app.js via node. Exit 0 on all pass."""
import json, math, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0

def check(name, cond, detail=""):
    global passed, failed
    if cond: passed += 1; print("PASS", name)
    else: failed += 1; print("FAIL", name, detail)

def calc(inp):
    js = "const a=require(%s);process.stdout.write(JSON.stringify(a.calculate(JSON.parse(process.argv[1]))))" % json.dumps(os.path.join(ROOT, "app.js"))
    return json.loads(subprocess.run(["node", "-e", js, json.dumps(inp)], capture_output=True, text=True, check=True).stdout)

def ids(r): return {a["id"] for a in r["alerts"]}

for f in ["index.html", "style.css", "app.js", "tests/verify_mvp.py"]:
    check("file exists " + f, os.path.exists(os.path.join(ROOT, f)))
src = "".join(open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ["index.html", "app.js", "style.css"])
check("no CDN/external scripts", "cdn." not in src and "<script src=\"http" not in src)
check("no ASP links", "a8.net" not in src and "px.a8" not in src and "amazon" not in src.lower())
check("localStorage key", "grad_school_vs_job_checker_v1" in src)
check("badge present", "参考目安（2026年12月時点）" in src)
check("disclaimer present", "免責" in src)

# T01 national standard
t1 = calc({"univ": "national", "masterJasso": 0, "bonusMonths": 4, "takeHomePct": 78, "rateOfReturnPct": 0})
check("T01 national master tuition 1,353,600", t1["tuition"]["master"] == 1353600, t1["tuition"])
check("T01 bachelor ahead at 24", t1["opp"]["aheadAt24"] > 0)
check("T01 master overtakes in 30s-40s", t1["breakevenB"] is not None and 30 <= t1["breakevenB"] <= 45, t1["breakevenB"])
check("T01 breakeven reported as age (int)", isinstance(t1["breakevenB"], int))

# T02 full JASSO + full exemption: +2,112,000 net wealth vs T01, earlier breakeven
t2 = calc({"univ": "national", "masterJasso": 88000, "masterExempt": "full"})
check("T02 net +2,112,000", t2["wealth"]["B"] - t1["wealth"]["B"] == 2112000, t2["wealth"]["B"] - t1["wealth"]["B"])
check("T02 repay 0", t2["opp"]["masterLoanRepay"] == 0)
check("T02 breakeven earlier than T01", t2["breakevenB"] < t1["breakevenB"], (t2["breakevenB"], t1["breakevenB"]))
check("T02 route A unchanged", t2["wealth"]["A"] == t1["wealth"]["A"])

# T03 SPRING x JASSO overlap
t3 = calc({"doctorRoute": "spring", "doctorJassoConcurrent": True})
check("T03 overlap alert", "spring_jasso_overlap" in ids(t3))
check("T03 130 alert", "dependent_130" in ids(t3))
t3b = calc({"doctorRoute": "spring", "doctorJassoConcurrent": False})
check("T03b no overlap alert without concurrent JASSO", "spring_jasso_overlap" not in ids(t3b))

# T04 JSPS DC + age >= 23
t4 = calc({"doctorRoute": "jsps_dc", "age": 23})
check("T04 specific relative excluded alert", "specific_relative_excluded" in ids(t4))
check("T04 130 alert", "dependent_130" in ids(t4))
t4b = calc({"doctorRoute": "none", "age": 21, "taMan": 60})
check("T04b low income young -> no alerts besides info", ids(t4b) == {"initial_salary_illusion"}, ids(t4b))

# T05 private, no exemption, 5% return -> later breakeven
t5 = calc({"univ": "private", "masterJasso": 88000, "masterExempt": "none", "rateOfReturnPct": 5})
check("T05 private tuition 1,901,720", t5["tuition"]["master"] == 1901720, t5["tuition"])
check("T05 breakeven later than T01 (or never)", t5["breakevenB"] is None or t5["breakevenB"] > t1["breakevenB"], t5["breakevenB"])
check("T05 repay burden alert", "repay_burden" in ids(t5))
check("T05 repay 2,112,000", t5["opp"]["masterLoanRepay"] == 2112000)

# T06 100% waiver, TA 0, JASSO 0
t6 = calc({"waiverPct": 100, "taMan": 0, "masterJasso": 0})
check("T06 tuition 0", t6["tuition"]["master"] == 0 and t6["tuition"]["doctor"] == 0)
vals = [t6["wealth"][k] for k in "ABC"]
check("T06 no NaN/Infinity", all(isinstance(v, (int, float)) and math.isfinite(v) for v in vals), vals)

# Edge cases
e = calc({"univ": "bogus", "waiverPct": "abc", "age": -3, "takeHomePct": "x", "masterExempt": "weird"})
check("edge invalid inputs fall back", e["state"]["univ"] == "national" and e["state"]["waiverPct"] == 0 and e["state"]["takeHomePct"] == 78 and e["state"]["masterExempt"] == "none")
e = calc({"univ": "custom", "customMasterTuition": 3000000, "customDoctorTuition": 0})
check("edge custom tuition", e["tuition"]["master"] == 3000000)
e = calc({"univ": "private", "masterExempt": "full"})
check("edge private over-trust alert", "private_exempt_overtrust" in ids(e))
e = calc({"takeHomePct": 0})
check("edge take-home 0% no crash", e["wealth"]["A"] == 0)
e = calc({"rateOfReturnPct": 5, "wageMultiplier": 0.5})
check("edge multiplier lowers wealth", e["wealth"]["A"] < calc({"rateOfReturnPct": 5})["wealth"]["A"])
e = calc({"masterJasso": 88000, "masterExempt": "half"})
check("edge half exemption repay 1,056,000", e["opp"]["masterLoanRepay"] == 1056000)

print("\n%d passed, %d failed" % (passed, failed))
sys.exit(0 if failed == 0 else 1)
