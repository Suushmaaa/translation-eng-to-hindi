import React, { useState } from 'react';
import './App.css';

function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');

  const handleFileChange = (event) => {
    const file = event.target.files[0];
    if (file && file.type === 'application/pdf') {
      setSelectedFile(file);
      setError('');
      setDownloadUrl('');
    } else {
      setError('Please select a valid PDF file.');
      setSelectedFile(null);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!selectedFile) {
      setError('Please select a PDF file first.');
      return;
    }

    setIsLoading(true);
    setError('');
    setDownloadUrl('');

    const formData = new FormData();
    formData.append('pdf', selectedFile);

    try {
      const response = await fetch('http://localhost:5000/api/translate', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        // Create a blob from the response and download it
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        setDownloadUrl(url);
      } else {
        const errorData = await response.json();
        setError(errorData.error || 'Translation failed. Please try again.');
      }
    } catch (err) {
      setError('Network error. Please check if the backend server is running.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownload = () => {
    if (downloadUrl) {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'translated-hindi.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>PDF Translator</h1>
        <p>Upload an English PDF to translate it to Hindi</p>
        
        <form onSubmit={handleSubmit} className="upload-form">
          <input
            type="file"
            accept=".pdf"
            onChange={handleFileChange}
            className="file-input"
            disabled={isLoading}
          />
          <button 
            type="submit" 
            disabled={!selectedFile || isLoading}
            className="submit-btn"
          >
            {isLoading ? 'Translating...' : 'Translate PDF'}
          </button>
        </form>

        {error && <p className="error">{error}</p>}
        
        {downloadUrl && (
          <div className="download-section">
            <p>Translation completed!</p>
            <button onClick={handleDownload} className="download-btn">
              Download Translated PDF
            </button>
          </div>
        )}
      </header>
    </div>
  );
}

export default App;
