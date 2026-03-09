
import os
import sys
import unittest
import shutil
import json
from unittest.mock import MagicMock

# Mock ansible.module_utils.basic BEFORE importing the library
sys.modules['ansible'] = MagicMock()
sys.modules['ansible.module_utils'] = MagicMock()
sys.modules['ansible.module_utils.basic'] = MagicMock()

# Now we can import, but we need to ensure AnsibleModule is available on the mocked module
mock_ansible_basic = sys.modules['ansible.module_utils.basic']
mock_ansible_basic.AnsibleModule = MagicMock

# Add library to path
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '../library')))
import manage_pnets

class TestManagePnets(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = "/tmp/pnet_test"
        if os.path.exists(self.tmp_dir):
            shutil.rmtree(self.tmp_dir)
        os.makedirs(self.tmp_dir)
        self.unl_path = os.path.join(self.tmp_dir, "test.unl")
        self.out_path = os.path.join(self.tmp_dir, "output.unl")

        # Create dummy UNL
        with open(self.unl_path, "w") as f:
            f.write("""<lab name="test" version="1">
    <topology>
        <nodes>
            <node id="1" name="Router1" type="iol" />
        </nodes>
        <networks>
            <network id="1" type="pnet0" name="Net1" />
            <network id="2" type="pnet1" name="Net2" />
            <network id="3" type="bridge" name="Net3" />
            <network id="4" type="pnet0" name="Net4" /> 
        </networks>
    </topology>
</lab>""")

    def test_count_needed(self):
        # Setup the mock module instance
        mock_module_instance = MagicMock()
        mock_module_instance.params = {
            "state": "count_needed",
            "unl_path": self.unl_path,
            "out_path": None,
            "allocated_pnets": []
        }
        
        # Define side effect for exit_json to assert values
        def exit_json(**kwargs):
            self.assertEqual(kwargs['needed'], 2) # pnet0 and pnet1
            self.assertEqual(kwargs['unique_placeholders'], ['pnet0', 'pnet1'])
        
        mock_module_instance.exit_json.side_effect = exit_json
        
        # Configure the class to return our instance
        mock_ansible_basic.AnsibleModule.return_value = mock_module_instance
        
        manage_pnets.run_module()

    def test_apply_allocation(self):
        # Setup the mock module instance
        mock_module_instance = MagicMock()
        mock_module_instance.params = {
            "state": "apply_allocation",
            "unl_path": self.unl_path,
            "out_path": self.out_path,
            "allocated_pnets": ["pnet100", "pnet101"]
        }
        
        def exit_json(**kwargs):
            # Verify file was created
            if not os.path.exists(self.out_path):
                raise AssertionError("Output file not created")
                
            with open(self.out_path, "r") as f:
                content = f.read()
                # Simple string checks
                if 'type="pnet100"' not in content:
                    raise AssertionError("pnet100 not found in output")
                if 'type="pnet101"' not in content:
                    raise AssertionError("pnet101 not found in output")
                if 'type="pnet0"' in content:
                    raise AssertionError("pnet0 still present in output")
        
        mock_module_instance.exit_json.side_effect = exit_json
        
        mock_ansible_basic.AnsibleModule.return_value = mock_module_instance
        
        manage_pnets.run_module()

if __name__ == '__main__':
    unittest.main()
