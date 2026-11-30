import { useEffect, useRef } from 'react';

interface SerialMonitorProps {
  text: string;
  onClear: () => void;
}

export function SerialMonitor({ text, onClear }: SerialMonitorProps) {
  const outputRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const output = outputRef.current;
    if (output) output.scrollTop = output.scrollHeight;
  }, [text]);

  return (
    <section className="serial-pane">
      <div className="panel-heading serial-heading">
        <span>Serial Monitor</span>
        <span className="serial-baud">9600 baud</span>
        <button type="button" className="button button-tiny" onClick={onClear}>
          Clear
        </button>
      </div>
      <pre className="serial-output" ref={outputRef} data-testid="serial-output">
        {text || <span className="serial-placeholder">Serial output will appear here.</span>}
      </pre>
    </section>
  );
}
