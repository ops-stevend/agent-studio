import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Bot, Flag, LogIn, LogOut } from 'lucide-react';
import { conversationHandles } from '../graph.js';
import type { PortDefinition } from '@swarm-studio/domain';
export type CanvasNodeData = {
  name: string;
  icon: string | null;
  runtime: string;
  version: string;
  kind: string;
  inputs: PortDefinition[];
  outputs: PortDefinition[];
  valid: boolean;
  connectable: boolean;
  communicationVisible?: boolean;
  communicationConnectable?: boolean;
};
export type CanvasFlowNode = Node<CanvasNodeData, 'agent' | 'control'>;
function portType(port: PortDefinition): string {
  return typeof port.schema === 'boolean'
    ? port.schema
      ? 'any'
      : 'never'
    : typeof port.schema.type === 'string'
      ? port.schema.type
      : 'JSON';
}
export const CanvasNode = memo(function CanvasNode({
  id,
  data,
  selected,
}: NodeProps<CanvasFlowNode>) {
  const Icon =
    data.kind === 'end'
      ? Flag
      : data.kind === 'swarm_input'
        ? LogIn
        : data.kind === 'swarm_output'
          ? LogOut
          : Bot;
  return (
    <div
      className={`studio-node ${selected ? 'is-selected' : ''} ${data.valid ? '' : 'has-errors'}`}
      data-node-id={id}
    >
      <div className="studio-node-title">
        <span className="studio-node-icon">{data.icon || <Icon size={19} />}</span>
        <div>
          <strong>{data.name}</strong>
          <span>{data.kind === 'agent' ? data.runtime : data.kind.replaceAll('_', ' ')}</span>
        </div>
        <i
          className={`studio-config-dot ${data.valid ? '' : 'invalid'}`}
          title={data.valid ? 'Configuration resolved' : 'Configuration needs attention'}
        />
      </div>
      <div className="studio-node-port-list">
        <div>
          {data.inputs.map((port, index) => (
            <div className="studio-node-port input" key={port.id}>
              <Handle
                type="target"
                position={Position.Left}
                id={port.id}
                style={{ top: 82 + index * 25 }}
                isConnectable={data.connectable}
                aria-label={`Input ${port.name}`}
              />
              <span>{port.name}</span>
              <small>{portType(port)}</small>
            </div>
          ))}
        </div>
        <div>
          {data.outputs.map((port, index) => (
            <div className="studio-node-port output" key={port.id}>
              <small>{portType(port)}</small>
              <span>{port.name}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={port.id}
                style={{ top: 82 + index * 25 }}
                isConnectable={data.connectable}
                aria-label={`Output ${port.name}`}
              />
            </div>
          ))}
        </div>
      </div>
      {data.kind === 'agent' && (
        <>
          <Handle
            type="target"
            position={Position.Top}
            id={conversationHandles.input}
            className="studio-message-handle"
            isConnectable={data.communicationConnectable ?? false}
            style={{ visibility: data.communicationVisible ? 'visible' : 'hidden' }}
            aria-label="Conversation input"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id={conversationHandles.output}
            className="studio-message-handle"
            isConnectable={data.communicationConnectable ?? false}
            style={{ visibility: data.communicationVisible ? 'visible' : 'hidden' }}
            aria-label="Conversation output"
          />
        </>
      )}
      <div className="studio-node-footer">
        <span>{data.kind === 'agent' ? `Version ${data.version}` : 'Deterministic control'}</span>
        <span>Not running</span>
      </div>
    </div>
  );
});
