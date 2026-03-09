from ansible.module_utils.basic import AnsibleModule
from xml.etree import ElementTree as ET
import os


# ----------------------------------------------------
# Parse UNL and extract pnet placeholder elements
# ----------------------------------------------------
def parse_unl(unl_path):
    tree = ET.parse(unl_path)
    root = tree.getroot()

    pnet_elems = []
    for n in root.findall(".//network"):
        t = n.get("type") or ""
        if t.startswith("pnet"):
            pnet_elems.append(n)

    return tree, pnet_elems


# ----------------------------------------------------
# MAIN MODULE
# ----------------------------------------------------
def run_module():
    module_args = dict(
        state=dict(type='str', required=True, choices=["count_needed", "apply_allocation"]),
        unl_path=dict(type='str', required=True),
        out_path=dict(type='str', required=False),
        allocated_pnets=dict(type='list', elements='str', required=False, default=[])
    )

    module = AnsibleModule(argument_spec=module_args)

    state = module.params["state"]
    unl_path = module.params["unl_path"]
    out_path = module.params["out_path"]
    allocated_pnets = module.params["allocated_pnets"]

    if not os.path.exists(unl_path):
        module.fail_json(msg=f"UNL file not found at {unl_path}")

    # ------------------------------------------------
    # COUNT MODE
    # ------------------------------------------------
    if state == "count_needed":
        _, pnet_elems = parse_unl(unl_path)
        placeholders = sorted(set(e.get("type") for e in pnet_elems))

        module.exit_json(
            changed=False,
            needed=len(placeholders),
            placeholders=placeholders
        )

    # ------------------------------------------------
    # APPLY ALLOCATION MODE
    # ------------------------------------------------
    if state == "apply_allocation":
        if not out_path:
            module.fail_json(msg="out_path is required for apply_allocation")

        tree, pnet_elems = parse_unl(unl_path)

        placeholders = sorted(set(e.get("type") for e in pnet_elems))
        needed = len(placeholders)

        if needed == 0:
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            tree.write(out_path, encoding="utf-8", xml_declaration=True)

            module.exit_json(
                changed=False,
                message="No PNets found in UNL",
                out_unl=out_path
            )

        if len(allocated_pnets) < needed:
            module.fail_json(
                msg="Allocated PNets from API are fewer than required",
                needed=needed,
                allocated=len(allocated_pnets)
            )

        # Map placeholders → allocated pnets
        placeholder_map = dict(zip(placeholders, allocated_pnets))

        # Replace PNets (duplicates handled)
        for elem in pnet_elems:
            old = elem.get("type")
            elem.set("type", placeholder_map[old])

        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        tree.write(out_path, encoding="utf-8", xml_declaration=True)

        module.exit_json(
            changed=True,
            allocated_pnets=allocated_pnets,
            out_unl=out_path
        )


def main():
    run_module()


if __name__ == "__main__":
    main()
