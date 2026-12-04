#!/usr/bin/env python3
"""Build the pinned FashionCLIP vision graph and an export-only FP32 text graph."""

import argparse
import hashlib
import json
import tempfile
from importlib.metadata import version
from pathlib import Path

import onnx
from onnx import TensorProto
from onnx.utils import Extractor
from onnxruntime.quantization import QuantType, quantize_dynamic

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "apps/api/model-manifests/fashion-clip-int8.json").read_text())


def verify(file, expected):
    with file.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected:
        raise ValueError(f"{file}: expected SHA-256 {expected}, received {actual}")


def verify_tools():
    requirements = Path(__file__).with_suffix(".requirements.txt").read_text()
    for requirement in requirements.splitlines():
        package, expected = requirement.split("==")
        if version(package) != expected:
            raise ValueError(f"Export requires {package}=={expected}")


def quantize_vision(source, destination, temporary):
    graph = onnx.load(source, load_external_data=False).graph
    weights = {item.name: item for item in graph.initializer}
    selected = [
        node.name
        for node in graph.node
        if node.name.startswith("/vision_model/encoder/layers.")
        and node.op_type == "MatMul"
        and node.domain in ("", "ai.onnx")
        and len(node.input) == 2
        and node.input[1] in weights
        and weights[node.input[1]].data_type == TensorProto.FLOAT
        and len(weights[node.input[1]].dims) == 2
    ]
    if len(selected) != 72:
        raise ValueError(f"Expected 72 vision MatMuls, found {len(selected)}")
    del graph, weights
    quantized = temporary / "quantized.onnx"
    quantize_dynamic(
        source,
        quantized,
        op_types_to_quantize=["MatMul"],
        per_channel=True,
        weight_type=QuantType.QInt8,
        nodes_to_quantize=selected,
        extra_options={"MatMulConstBOnly": True},
    )
    model = onnx.load(quantized, load_external_data=False)
    vision = Extractor(model).extract_model(["pixel_values"], ["image_embeds"])
    if sum(node.op_type == "MatMulInteger" for node in vision.graph.node) != 72:
        raise ValueError("Vision graph must retain exactly 72 quantized MatMuls")
    onnx.save(vision, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("text_graph", type=Path)
    parser.add_argument("--reuse-vision", type=Path)
    args = parser.parse_args()
    verify_tools()
    if args.out.resolve() == args.text_graph.resolve():
        parser.error("The artifact directory and FP32 text graph need distinct paths")
    if any(path.exists() or path.is_symlink() for path in (args.out, args.text_graph)):
        parser.error("Use fresh paths for the artifact directory and FP32 text graph")
    if not args.text_graph.parent.is_dir():
        parser.error("The parent directory for the FP32 text graph must exist")
    source = args.snapshot / "onnx/model.onnx"
    verify(source, MANIFEST["sourceGraphSha256"])

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".fashion-clip-export-", dir=args.out.parent) as directory:
        temporary = Path(directory)
        vision = args.reuse_vision or temporary / "vision-inline.onnx"
        if args.reuse_vision is None:
            quantize_vision(source, vision, temporary)
        verify(vision, MANIFEST["visionGraphSha256"])
        model = onnx.load(vision, load_external_data=False)
        staged = temporary / "artifact"
        staged.mkdir()
        output = staged / "vision.onnx"
        onnx.save_model(
            model, output, save_as_external_data=True, all_tensors_to_one_file=True,
            location="vision.data", size_threshold=1024, convert_attribute=False,
        )
        onnx.checker.check_model(str(output))
        for name in ("vision.onnx", "vision.data"):
            verify(staged / name, MANIFEST["files"][name])

        original = onnx.load(source, load_external_data=False)
        text = Extractor(original).extract_model(["input_ids", "attention_mask"], ["text_embeds"])
        with args.text_graph.open("xb") as output_text:
            onnx.save(text, output_text)
        staged.rename(args.out)


if __name__ == "__main__":
    main()
