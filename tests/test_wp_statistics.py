import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "warmtepompcentrale"))
from wp_statistics import advance, empty_day, defrost_cycles, classify, metrics, power

def rec(state, unit=""):
    return {"state": str(state), "attributes": {"unit_of_measurement": unit}}

class StatisticsTests(unittest.TestCase):
    def test_cv_ww_switch_is_not_start(self):
        day = empty_day(0)
        advance(day, {
            "compressor": [(0,rec("off")),(60,rec("on")),(3660,rec("off"))],
            "valve": [(0,rec("ruimteverwarming")),(1860,rec("warm tapwater"))],
            "electric": [(0,rec(2,"kW"))],
            "thermal": [(0,rec(8000,"W"))],
        }, 3660)
        self.assertAlmostEqual(day["totals"]["cv"]["electric"], 1)
        self.assertAlmostEqual(day["totals"]["ww"]["electric"], 1)
        self.assertAlmostEqual(day["totals"]["cv"]["thermal"], 4)
        self.assertEqual(day["totals"]["cv"]["starts"], 1)
        self.assertEqual(day["totals"]["ww"]["starts"], 0)
        self.assertEqual(day["totals"]["ww"]["seconds"], 1800)
        self.assertEqual(metrics(day,(0,{},None),3660)["sensor.wp_role_wp_dag_cop_cv"]["state"],"4.0")

    def test_chunk_boundary_no_duplicate_start(self):
        day = empty_day(0)
        advance(day, {"compressor":[(0,rec("off")),(50,rec("on"))],"valve":[(0,rec("CV"))],"electric":[(0,rec(1000,"W"))],"thermal":[(0,rec(3,"kW"))]},100)
        advance(day, {"compressor":[(100,rec("on"))],"valve":[(100,rec("CV"))],"electric":[(100,rec(1000,"W"))],"thermal":[(100,rec(3,"kW"))]},200)
        self.assertEqual(day["totals"]["cv"]["starts"],1)
        self.assertEqual(day["totals"]["cv"]["seconds"],150)
        self.assertAlmostEqual(day["totals"]["cv"]["electric"],150/3600)

    def test_unknown_valve_not_counted(self):
        day=empty_day(0)
        advance(day,{"compressor":[(0,rec("off")),(1,rec("on"))],"valve":[(0,rec("unknown"))],"electric":[(0,rec(2,"kW"))],"thermal":[(0,rec(8,"kW"))]},100)
        self.assertEqual(day["totals"]["cv"]["electric"],0)
        self.assertEqual(day["totals"]["ww"]["starts"],0)
        self.assertEqual(metrics(day,(None,{},None),100)["sensor.wp_role_wp_elektrisch_cv_vandaag"]["state"],"unavailable")

    def test_defrost_debounce_and_real_transitions(self):
        events=[(0,rec("off")),(100,rec("on")),(400,rec("off")),(500,rec("on")),(700,rec("off")),(1800,rec("on")),(2100,rec("off"))]
        count,last,_=defrost_cycles(events,0,1200)
        self.assertEqual(count,2)
        self.assertEqual(last["duration"],5)
        count,last,_=defrost_cycles([(0,rec("on")),(300,rec("off"))],0,1200)
        self.assertEqual(count,0)
        self.assertEqual(last,{})
        count,last,_=defrost_cycles([(0,rec("off")),(100,rec("on")),(200,rec("unavailable")),(300,rec("off"))],0,1200)
        self.assertEqual(count,1)
        self.assertEqual(last,{})

    def test_power_and_mode(self):
        self.assertEqual(power(rec(2.5,"kW")),2500)
        self.assertEqual(power(rec(-1,"W")),0)
        self.assertIsNone(power(rec(10,"A")))
        self.assertEqual(classify("Tank heating"),"ww")
        self.assertIsNone(classify("Unknown"))

if __name__ == "__main__":
    unittest.main()
